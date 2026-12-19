// lexi-index-stub.mjs - the app barrel for the Lexi adapter test.
//
// The real index.js is a browser bundle entry (React, vendor facade), so it
// cannot load in Node. The Lexi adapter only needs the library base class
// (cache helpers) and a logger; the base class is re-exported from the real
// session-services.js so the cache behaviour under test is the shipped one.

import { LibraryAdapter } from "../../../public/assets/session-services.js";

export { LibraryAdapter };

export const logger = {
  debug: () => {},
  info: () => {},
  warn: () => {},
  error: () => {},
  action: () => {},
  performance: () => {},
};
