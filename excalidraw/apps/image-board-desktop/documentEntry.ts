export const isDocumentFile = (name: string) => /\.(html?|md|markdown|txt)$/i.test(name);

/** No recursive guessing: only a single document or an unambiguous HTML index. */
export function documentEntry<T extends { name: string }>(files: T[]) {
  if (files.length < 2) return files[0];
  const indexes = files.filter(file => /^index\.html?$/i.test(file.name));
  if (indexes.length === 1) return indexes[0];
  throw new Error("目录中有多份文档，请只保留一个入口，或将主页面命名为 index.html。");
}
