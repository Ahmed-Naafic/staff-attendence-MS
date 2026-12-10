/*
 * "Find a page" in the sidebar: every link of the role's navigation as one flat list, each page with the
 * menu it sits in (so Fees → Overview and Examinations → Overview can be told apart), filtered by what
 * was typed. Matching ignores case and accents and looks at the page's name and its menu's name.
 */

const fold = (text) =>
  String(text ?? '')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .trim();

/** Every link: [{ to, label, icon, end?, group? }] — group is the label of the menu the page is in. */
export function flattenLinks(sections) {
  return sections.flatMap((section) =>
    section.items.flatMap((item) => (item.children ? item.children.map((child) => ({ ...child, group: item.label })) : [item])),
  );
}

/** The links matching the query: every word must appear in the page's name or its menu's name. */
export function searchLinks(links, query) {
  const words = fold(query).split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  return links.filter((link) => {
    const text = `${fold(link.label)} ${fold(link.group)}`;
    return words.every((word) => text.includes(word));
  });
}

/** Large menus get the search; short ones (Super Admin, Accountant) don't need it. */
export const SEARCH_FROM = 12;
