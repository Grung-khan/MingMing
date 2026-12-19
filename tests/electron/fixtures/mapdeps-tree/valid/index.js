// valid: a 2-entry catalog whose call indices all resolve.
const __vite__mapDeps = (i, m = __vite__mapDeps, d = m.f || (m.f = [ "./a.js", "./b.js" ])) => i.map(i => d[i]);
const preload = __vite__mapDeps([ 1, 0 ]);
