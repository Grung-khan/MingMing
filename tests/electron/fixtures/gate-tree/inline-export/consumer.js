import main, { greet, answer, Thing } from "./lib.js";
export { greet as hello } from "./lib.js";
const lazy = () => import("./lib.js");
export { main, greet, answer, Thing, lazy };
