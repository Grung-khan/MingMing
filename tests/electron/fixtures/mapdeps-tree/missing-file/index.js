// missing-file: catalog entry "./gone.js" is not on disk.
const __vite__mapDeps = (i, m = __vite__mapDeps, d = m.f || (m.f = [ "./a.js", "./gone.js" ])) => i.map(i => d[i]);
const preload = __vite__mapDeps([ 1 ]);
