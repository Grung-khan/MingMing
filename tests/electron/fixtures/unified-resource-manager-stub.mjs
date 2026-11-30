// unified-resource-manager-stub.mjs — the real module pulls in the whole app
// barrel. settings-config.js only needs these six names, and the tests below
// never touch the resource manager.

export const readImportedResources = async () => [];
export const syncAndroidImportedResources = async () => [];
export const parseLocalDirFromPath = () => null;
export const titleFromId = (id) => id;
export const resourceType = () => "qbank";
export const platformFromId = () => "other";
