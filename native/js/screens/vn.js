// A visual novel's pictures and sounds are inside its story file. They are laid
// out as files of their own while it is played, so the screen can read them.
(function (g) {
  'use strict';
  const fs = g.__node['node:fs'];
  const preview = g.__api.sharePreview;
  const Safe = g.__require('app/safe-delete.js');
  // The novel's folder is made for playing it and emptied of what was put there.
  const clear = (dir) => {
    Safe.dropScratch(dir);
    fs.mkdirSync(dir, { recursive: true });
  };
  Object.assign(g.__api, {
    // The pictures offered for sharing are laid out as files, to be shown small.
    sharePreview(kind, id, extra, dir) {
      const lay = (out) => {
        clear(dir);
        out.media.forEach((one, n) => {
          if (!one.thumb) return;
          one.thumb = Safe.keepScratch(dir, `t${n}`, Buffer.from(one.thumb.slice(one.thumb.indexOf(',') + 1), 'base64'));
        });
        return out;
      };
      const out = preview(kind, id, extra);
      // A visual novel's cartridges are read first, so that answer comes later.
      return out.then ? out.then(lay) : lay(out);
    },
    async vnOpen(id, dir) {
      const story = await g.__api.vnStory(id);
      clear(dir);
      const put = (name, base64) => Safe.keepScratch(dir, name, Buffer.from(base64, 'base64'));
      let n = 0;
      for (const image of Object.values(story.images || {})) {
        const at = image.src.indexOf(',');
        image.file = image.video ? '' : put(`i${n++}`, image.src.slice(at + 1));
        delete image.src;
        delete image.thumb;
      }
      for (const sound of Object.values(story.sounds || {})) {
        sound.file = put(`s${n++}`, sound.data);
        delete sound.data;
      }
      return story;
    },
    vnClose(dir) {
      Safe.dropScratch(dir);
    },
  });
})(globalThis);
