// unified-resource-manager-stub.mjs — the real module pulls in the whole app
// barrel. settings-config.js only needs these eight names, and the tests below
// never touch the resource manager.

export const readImportedResources = async () => [];
export const writeImportedResources = () => {};
export const reconcileCatalogSources = (raw, { liveScanIds, liveScanOk, normId } = {}) => {
  const normalize = typeof normId === "function" ? normId : (v) => String(v || "");
  const resources = (Array.isArray(raw) ? raw : []).map((r) => ({
    ...r,
    id: normalize(r.id || r.resourceId),
    resourceId: normalize(r.id || r.resourceId),
  }));
  const live = liveScanIds instanceof Set ? liveScanIds : new Set(liveScanIds || []);
  const kept = liveScanOk ? resources.filter((r) => live.has(r.id)) : resources;
  return {
    resources: kept,
    survivingImported: kept.filter((r) => r.__source === "imported"),
    pruned: resources.filter((r) => !kept.includes(r)),
  };
};
export const syncAndroidImportedResources = async () => [];
export const parseLocalDirFromPath = () => null;
export const titleFromId = (id) => id;
export const resourceType = () => "qbank";
export const platformFromId = () => "other";
