import def, { add, sub } from "./math.js";
import { add as viaStar } from "./star.js";

export async function use() {
    const mod = await import("./math.js");
    return [def(1, 2), add(1, 2), sub(3, 1), viaStar(2, 2), mod.add(1, 1)];
}
