import * as Print from 'expo-print';
import { File } from 'expo-file-system';
import type { Db } from '../core/db/types';
import { cashFlow, listTransactions, listWallets } from '../core/engine';
import { toCsv, toReportHtml, toXlsx, type ExportLabels, type SummaryLine } from '../core/export/exporters';
import { formatMoney } from '../core/money';
import { translate, type Lang } from '../i18n';
import { saveToPickedFolder, shareFile, writeTemp } from './files';

export type ExportFormat = 'pdf' | 'xlsx' | 'csv';

function labels(lang: Lang, from: string, to: string): ExportLabels {
  const t = (k: string) => translate(lang, k);
  return {
    rtl: lang === 'ar',
    title: t('transactionsTitle'),
    generatedAt: `${t('generated')}: ${new Date().toLocaleString(lang === 'ar' ? 'ar-SY' : 'en-GB')}`,
    period: `${from} → ${to}`,
    columns: {
      date: t('date'), type: t('kind'), wallet: t('wallet'), toWallet: t('toWallet'), category: t('category'), amount: t('amount'),
      currency: t('currency'), toAmount: t('receivedAmount').replace(' ({c})', ''), toCurrency: t('currency'), note: t('note'),
    },
    types: Object.fromEntries(['income', 'expense', 'transfer', 'debt_in', 'debt_out', 'adjustment'].map((k) => [k, t(`type_${k}`)])),
    summary: t('cashFlow'), income: t('income'), expense: t('expenses'), net: t('net'), wallets: t('tabWallets'), balance: t('balance'),
    privacyNote: t('privacyNoteExport'),
  };
}

export async function exportData(db: Db, format: ExportFormat, lang: Lang, from: string, to: string, destination: 'share' | 'folder'): Promise<void> {
  const rows = await listTransactions(db, { from, to, limit: 1_000_000 });
  const wallets = (await listWallets(db)).map((w) => ({ name: w.name, currency: w.currency, balance: w.balance }));
  const cf = await cashFlow(db, from, to);
  const currencies = new Set([...Object.keys(cf.income), ...Object.keys(cf.expense)]);
  const summary: SummaryLine[] = [...currencies].map((c) => ({ currency: c, income: cf.income[c] ?? 0, expense: cf.expense[c] ?? 0 }));
  const l = labels(lang, from, to);
  const base = `mizan-${from}_${to}`;

  let name: string;
  let mime: string;
  let content: string | Uint8Array;
  if (format === 'csv') {
    name = `${base}.csv`;
    mime = 'text/csv';
    content = toCsv(rows, l, lang);
  } else if (format === 'xlsx') {
    name = `${base}.xlsx`;
    mime = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
    content = toXlsx(rows, wallets, summary, l, lang);
  } else {
    name = `${base}.pdf`;
    mime = 'application/pdf';
    const html = toReportHtml(rows, wallets, summary, l, lang, (m, c) => formatMoney(m, c, lang));
    const { uri } = await Print.printToFileAsync({ html });
    const pdf = new File(uri);
    content = await pdf.bytes();
    pdf.delete();
  }

  if (destination === 'folder') {
    await saveToPickedFolder(name, mime, content);
    return;
  }
  const f = await writeTemp(name, content);
  await shareFile(f, mime, name);
}
