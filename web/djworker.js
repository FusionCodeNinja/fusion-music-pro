"use strict";
// DJ order for long queues, off the page's thread so the music never stutters.
importScripts("smartdj.js");
self.onmessage = (e) => {
  const { first, rest, all, ctx } = e.data;
  const tracksById = new Map(all.map((t) => [t.id, t]));
  const fam = self.SmartDJ.families(all);
  const ids = self.SmartDJ.order(first, rest, { ...ctx, fam, tracksById, badPairs: new Set(ctx.badPairs || []) });
  self.postMessage(ids);
};
