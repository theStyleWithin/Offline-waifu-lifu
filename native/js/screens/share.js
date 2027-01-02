// The pictures offered for sharing are laid out as files, to be shown small.
(function (g) {
  'use strict';
  const fs = g.__node['node:fs'];
  const preview = g.__api.sharePreview;
  const Safe = g.__require('app/safe-delete.js');
  g.__api.sharePreview = (kind, id, extra, dir) => {
    const out = preview(kind, id, extra);
    Safe.dropScratch(dir);
    fs.mkdirSync(dir, { recursive: true });
    out.media.forEach((one, n) => {
      if (!one.thumb) return;
      one.thumb = Safe.keepScratch(dir, `t${n}`, Buffer.from(one.thumb.slice(one.thumb.indexOf(',') + 1), 'base64'));
    });
    return out;
  };
})(globalThis);
