import { router } from 'expo-router';

// A category shortcut belongs to a Home tap, so keep it out of the URL and storage.
let pendingCategory: number | null = null;

export function openCategorySpending(categoryId: number) {
  pendingCategory = categoryId;
  router.push('/spending');
}

export function consumeCategoryShortcut() {
  const categoryId = pendingCategory;
  pendingCategory = null;
  return categoryId;
}
