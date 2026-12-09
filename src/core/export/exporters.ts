/**
 * CSV, XLSX and HTML (for PDF) exporters. Pure functions: they take rows and
 * return bytes/strings; the platform layer writes and shares the files.
 */
import { strToU8, zipSync } from 'fflate';
import type { TxRow } from '../engine/transactions';
import { toDecimalString } from '../money';

export interface ExportLabels {
  rtl: boolean;
  title: string;
  generatedAt: string;
  period: string;
  columns: { date: string; type: string; wallet: string; toWallet: string; category: string; amount: string; currency: string; toAmount: string; toCurrency: string; note: string };
  types: Record<string, string>;
  summary: string;
  income: string;
  expense: string;
  net: string;
  wallets: string;
  balance: string;
  privacyNote: string;
}

export interface WalletLine {
  name: string;
  currency: string;
  balance: number;
}

export interface SummaryLine {
  currency: string;
  income: number;
  expense: number;
}

function txCells(t: TxRow, l: ExportLabels, lang: 'ar' | 'en'): (string | number)[] {
  const cat = lang === 'ar' ? t.category_name_ar ?? t.category_name : t.category_name;
  return [
    t.date,
    l.types[t.type] ?? t.type,
    t.wallet_name,
    t.to_wallet_name ?? '',
    cat ?? '',
    toDecimalString(t.type === 'expense' || t.type === 'debt_out' ? -t.amount : t.amount, t.currency),
    t.currency,
    t.to_amount != null && t.to_currency ? toDecimalString(t.to_amount, t.to_currency) : '',
    t.to_currency ?? '',
    t.note ?? '',
  ];
}

function header(l: ExportLabels): string[] {
  const c = l.columns;
  return [c.date, c.type, c.wallet, c.toWallet, c.category, c.amount, c.currency, c.toAmount, c.toCurrency, c.note];
}

function csvCell(v: string | number): string {
  let s = String(v);
  // Neutralize spreadsheet formula injection.
  if (/^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** UTF-8 CSV with BOM so Excel shows Arabic correctly. */
export function toCsv(rows: TxRow[], l: ExportLabels, lang: 'ar' | 'en'): string {
  const lines = [header(l).map(csvCell).join(',')];
  for (const t of rows) lines.push(txCells(t, l, lang).map(csvCell).join(','));
  return '﻿' + lines.join('\r\n') + '\r\n';
}

function xmlEsc(s: string): string {
  return s
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function colName(i: number): string {
  let s = '';
  i++;
  while (i > 0) {
    const m = (i - 1) % 26;
    s = String.fromCharCode(65 + m) + s;
    i = Math.floor((i - 1) / 26);
  }
  return s;
}

function sheetXml(rows: (string | number)[][], rtl: boolean, numericCols: number[]): string {
  const body = rows
    .map((r, ri) => {
      const cells = r
        .map((v, ci) => {
          const ref = `${colName(ci)}${ri + 1}`;
          const isNum = ri > 0 && numericCols.includes(ci) && v !== '' && !Number.isNaN(Number(v));
          if (isNum) return `<c r="${ref}"><v>${Number(v)}</v></c>`;
          return `<c r="${ref}" t="inlineStr"${ri === 0 ? ' s="1"' : ''}><is><t xml:space="preserve">${xmlEsc(String(v))}</t></is></c>`;
        })
        .join('');
      return `<row r="${ri + 1}">${cells}</row>`;
    })
    .join('');
  return (
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">` +
    `<sheetViews><sheetView workbookViewId="0"${rtl ? ' rightToLeft="1"' : ''}><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>` +
    `<sheetData>${body}</sheetData></worksheet>`
  );
}

/** Minimal, standards-compliant .xlsx (SpreadsheetML) built with fflate. */
export function toXlsx(rows: TxRow[], wallets: WalletLine[], summary: SummaryLine[], l: ExportLabels, lang: 'ar' | 'en'): Uint8Array {
  const sheets: { name: string; xml: string }[] = [
    { name: l.summary, xml: sheetXml([[l.columns.currency, l.income, l.expense, l.net], ...summary.map((s) => [s.currency, toDecimalString(s.income, s.currency), toDecimalString(s.expense, s.currency), toDecimalString(s.income - s.expense, s.currency)])], l.rtl, [1, 2, 3]) },
    { name: l.wallets, xml: sheetXml([[l.columns.wallet, l.columns.currency, l.balance], ...wallets.map((w) => [w.name, w.currency, toDecimalString(w.balance, w.currency)])], l.rtl, [2]) },
    { name: l.title.slice(0, 31), xml: sheetXml([header(l), ...rows.map((t) => txCells(t, l, lang))], l.rtl, [5, 7]) },
  ];
  const safe = (n: string, i: number) => xmlEsc(n.replace(/[\\/?*[\]:]/g, ' ').slice(0, 31) || `Sheet${i + 1}`);
  const files: Record<string, Uint8Array> = {
    '[Content_Types].xml': strToU8(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
        `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>` +
        `<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>` +
        `<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>` +
        sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('') +
        `</Types>`,
    ),
    '_rels/.rels': strToU8(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
        `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    ),
    'xl/workbook.xml': strToU8(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>` +
        sheets.map((s, i) => `<sheet name="${safe(s.name, i)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('') +
        `</sheets></workbook>`,
    ),
    'xl/_rels/workbook.xml.rels': strToU8(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
        sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('') +
        `<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`,
    ),
    'xl/styles.xml': strToU8(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">` +
        `<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts>` +
        `<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>` +
        `<borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs>` +
        `<cellXfs count="2"><xf fontId="0"/><xf fontId="1" applyFont="1"/></cellXfs></styleSheet>`,
    ),
  };
  sheets.forEach((s, i) => (files[`xl/worksheets/sheet${i + 1}.xml`] = strToU8(s.xml)));
  return zipSync(files, { level: 6 });
}

function htmlEsc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/** Printable HTML report, rendered to PDF on-device by expo-print (no network). */
export function toReportHtml(rows: TxRow[], wallets: WalletLine[], summary: SummaryLine[], l: ExportLabels, lang: 'ar' | 'en', fmt: (minor: number, cur: string) => string): string {
  const dir = l.rtl ? 'rtl' : 'ltr';
  const sumRows = summary
    .map((s) => `<tr><td>${s.currency}</td><td class="pos">${fmt(s.income, s.currency)}</td><td class="neg">${fmt(s.expense, s.currency)}</td><td>${fmt(s.income - s.expense, s.currency)}</td></tr>`)
    .join('');
  const wRows = wallets.map((w) => `<tr><td>${htmlEsc(w.name)}</td><td>${fmt(w.balance, w.currency)}</td></tr>`).join('');
  const tRows = rows
    .map((t) => {
      const c = txCells(t, l, lang);
      const signed = t.type === 'expense' || t.type === 'debt_out' ? -t.amount : t.amount;
      return `<tr><td>${c[0]}</td><td>${htmlEsc(String(c[1]))}</td><td>${htmlEsc(String(c[2]))}${c[3] ? ' → ' + htmlEsc(String(c[3])) : ''}</td><td>${htmlEsc(String(c[4]))}</td><td class="${signed < 0 ? 'neg' : 'pos'}">${fmt(signed, t.currency)}</td><td>${htmlEsc(String(c[9]))}</td></tr>`;
    })
    .join('');
  return `<!DOCTYPE html><html dir="${dir}" lang="${lang}"><head><meta charset="utf-8"/>
<style>
 body{font-family:-apple-system,Roboto,"Noto Naskh Arabic","Noto Sans Arabic",sans-serif;color:#111;margin:24px;font-size:11px}
 h1{font-size:20px;margin:0 0 4px} h2{font-size:14px;margin:18px 0 6px;border-bottom:2px solid #0F766E;padding-bottom:3px}
 .meta{color:#555} table{width:100%;border-collapse:collapse} th,td{padding:4px 6px;border-bottom:1px solid #ddd;text-align:start}
 th{background:#F0FDFA} .pos{color:#15803D} .neg{color:#B91C1C} .note{margin-top:18px;color:#777;font-size:9px}
</style></head><body>
<h1>${htmlEsc(l.title)}</h1><div class="meta">${htmlEsc(l.period)} · ${htmlEsc(l.generatedAt)}</div>
<h2>${htmlEsc(l.summary)}</h2><table><tr><th>${l.columns.currency}</th><th>${l.income}</th><th>${l.expense}</th><th>${l.net}</th></tr>${sumRows}</table>
<h2>${htmlEsc(l.wallets)}</h2><table><tr><th>${l.columns.wallet}</th><th>${l.balance}</th></tr>${wRows}</table>
<h2>${htmlEsc(l.title)}</h2><table><tr><th>${l.columns.date}</th><th>${l.columns.type}</th><th>${l.columns.wallet}</th><th>${l.columns.category}</th><th>${l.columns.amount}</th><th>${l.columns.note}</th></tr>${tRows}</table>
<div class="note">${htmlEsc(l.privacyNote)}</div></body></html>`;
}
