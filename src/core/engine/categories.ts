import { z } from 'zod';
import type { Db } from '../db/types';
import { nowIso, uuid } from '../util';
import { audit, fail } from './base';

export interface Category {
  id: string;
  name: string;
  name_ar: string | null;
  type: 'income' | 'expense';
  parent_id: string | null;
  color: string | null;
  icon: string | null;
  archived: number;
  is_system: number;
  created_at: string;
  essential: number;
  is_donation: number;
}

export const CategoryInput = z.object({
  name: z.string().trim().min(1).max(60),
  nameAr: z.string().trim().max(60).nullish(),
  type: z.enum(['income', 'expense']),
  parentId: z.string().nullish(),
  color: z.string().max(16).nullish(),
  icon: z.string().max(32).nullish(),
  essential: z.boolean().default(false),
  isDonation: z.boolean().default(false),
});
export type CategoryInput = z.input<typeof CategoryInput>;

export const DEFAULT_CATEGORIES: { name: string; nameAr: string; type: 'income' | 'expense'; icon: string; color: string }[] = [
  { name: 'Salary', nameAr: 'راتب', type: 'income', icon: 'briefcase', color: '#2E7D32' },
  { name: 'Business', nameAr: 'عمل حر', type: 'income', icon: 'trending-up', color: '#388E3C' },
  { name: 'Gifts received', nameAr: 'هدايا', type: 'income', icon: 'gift', color: '#43A047' },
  { name: 'Other income', nameAr: 'دخل آخر', type: 'income', icon: 'plus-circle', color: '#66BB6A' },
  { name: 'Food & groceries', nameAr: 'طعام وبقالة', type: 'expense', icon: 'shopping-cart', color: '#E65100' },
  { name: 'Rent & housing', nameAr: 'إيجار وسكن', type: 'expense', icon: 'home', color: '#6D4C41' },
  { name: 'Utilities', nameAr: 'فواتير وخدمات', type: 'expense', icon: 'zap', color: '#F9A825' },
  { name: 'Transport', nameAr: 'مواصلات', type: 'expense', icon: 'truck', color: '#1565C0' },
  { name: 'Health', nameAr: 'صحة', type: 'expense', icon: 'heart', color: '#C62828' },
  { name: 'Education', nameAr: 'تعليم', type: 'expense', icon: 'book', color: '#4527A0' },
  { name: 'Communication', nameAr: 'اتصالات وإنترنت', type: 'expense', icon: 'wifi', color: '#00838F' },
  { name: 'Clothing', nameAr: 'ملابس', type: 'expense', icon: 'tag', color: '#AD1457' },
  { name: 'Family', nameAr: 'عائلة', type: 'expense', icon: 'users', color: '#5D4037' },
  { name: 'Charity', nameAr: 'صدقات وزكاة', type: 'expense', icon: 'heart', color: '#00695C' },
  { name: 'Entertainment', nameAr: 'ترفيه', type: 'expense', icon: 'film', color: '#6A1B9A' },
  { name: 'Other expenses', nameAr: 'مصاريف أخرى', type: 'expense', icon: 'more-horizontal', color: '#546E7A' },
];

export async function seedDefaultCategories(db: Db): Promise<void> {
  const n = (await db.first<{ n: number }>('SELECT COUNT(*) AS n FROM categories'))?.n ?? 0;
  if (n > 0) return;
  const now = nowIso();
  for (const c of DEFAULT_CATEGORIES) {
    await db.run(
      'INSERT INTO categories (id,name,name_ar,type,color,icon,is_system,created_at) VALUES (?,?,?,?,?,?,1,?)',
      [uuid(), c.name, c.nameAr, c.type, c.color, c.icon, now],
    );
  }
}

const ESSENTIAL_DEFAULTS = ['Food & groceries', 'Rent & housing', 'Utilities', 'Transport', 'Health', 'Education', 'Communication'];

/** v2 one-time: flag essential system categories and the charity category as donations. */
export async function seedCategoryFlagsV2(db: Db): Promise<void> {
  await db.run(
    `UPDATE categories SET essential=1 WHERE is_system=1 AND type='expense' AND name IN (${ESSENTIAL_DEFAULTS.map(() => '?').join(',')})`,
    ESSENTIAL_DEFAULTS,
  );
  await db.run("UPDATE categories SET is_donation=1 WHERE is_system=1 AND type='expense' AND name='Charity'");
  {
    const now = nowIso();
    await db.run("INSERT INTO categories (id,name,name_ar,type,color,icon,is_system,created_at) VALUES (?,?,?,?,?,?,1,?)", [
      uuid(), 'Bonus', 'مكافآت', 'income', '#81C784', 'award', now,
    ]);
    await db.run("INSERT INTO categories (id,name,name_ar,type,color,icon,is_system,created_at) VALUES (?,?,?,?,?,?,1,?)", [
      uuid(), 'Bills', 'فواتير', 'expense', '#FBC02D', 'file-text', now,
    ]);
  }
}

export async function createCategory(db: Db, input: CategoryInput): Promise<Category> {
  const v = CategoryInput.parse(input);
  return db.transaction(async () => {
    if (v.parentId) {
      const p = await getCategory(db, v.parentId);
      if (!p || p.type !== v.type) fail('invalid_parent_category');
    }
    const id = uuid();
    await db.run(
      'INSERT INTO categories (id,name,name_ar,type,parent_id,color,icon,created_at,essential,is_donation) VALUES (?,?,?,?,?,?,?,?,?,?)',
      [id, v.name, v.nameAr ?? null, v.type, v.parentId ?? null, v.color ?? null, v.icon ?? null, nowIso(), v.essential ? 1 : 0, v.isDonation && v.type === 'expense' ? 1 : 0],
    );
    const c = (await getCategory(db, id))!;
    await audit(db, 'create', 'category', id, null, c);
    return c;
  });
}

export async function updateCategory(db: Db, id: string, patch: Partial<CategoryInput> & { archived?: boolean }): Promise<Category> {
  return db.transaction(async () => {
    const before = await getCategory(db, id);
    if (!before) fail('category_not_found');
    if (patch.type && patch.type !== before.type) {
      const used = await db.first<{ n: number }>('SELECT COUNT(*) n FROM transactions WHERE category_id=?', [id]);
      if ((used?.n ?? 0) > 0) fail('category_type_locked');
    }
    const v = CategoryInput.parse({
      name: patch.name ?? before.name,
      nameAr: patch.nameAr !== undefined ? patch.nameAr : before.name_ar,
      type: patch.type ?? before.type,
      parentId: patch.parentId !== undefined ? patch.parentId : before.parent_id,
      color: patch.color !== undefined ? patch.color : before.color,
      icon: patch.icon !== undefined ? patch.icon : before.icon,
      essential: patch.essential ?? !!before.essential,
      isDonation: patch.isDonation ?? !!before.is_donation,
    });
    if (v.parentId === id) fail('invalid_parent_category');
    await db.run('UPDATE categories SET name=?, name_ar=?, type=?, parent_id=?, color=?, icon=?, archived=?, essential=?, is_donation=? WHERE id=?', [
      v.name, v.nameAr ?? null, v.type, v.parentId ?? null, v.color ?? null, v.icon ?? null,
      patch.archived === undefined ? before.archived : patch.archived ? 1 : 0, v.essential ? 1 : 0, v.isDonation && v.type === 'expense' ? 1 : 0, id,
    ]);
    const after = (await getCategory(db, id))!;
    await audit(db, 'update', 'category', id, before, after);
    return after;
  });
}

/** Deleting a category keeps its transactions (they become uncategorized). */
export async function deleteCategory(db: Db, id: string): Promise<void> {
  await db.transaction(async () => {
    const before = await getCategory(db, id);
    if (!before) fail('category_not_found');
    await db.run('DELETE FROM categories WHERE id=?', [id]);
    await audit(db, 'delete', 'category', id, before, null);
  });
}

export function getCategory(db: Db, id: string): Promise<Category | null> {
  return db.first<Category>('SELECT * FROM categories WHERE id=?', [id]);
}

export function listCategories(db: Db, type?: 'income' | 'expense', includeArchived = false): Promise<Category[]> {
  const where: string[] = [];
  const p: string[] = [];
  if (type) {
    where.push('type=?');
    p.push(type);
  }
  if (!includeArchived) where.push('archived=0');
  return db.all<Category>(
    `SELECT * FROM categories ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY type, is_system DESC, name`,
    p,
  );
}
