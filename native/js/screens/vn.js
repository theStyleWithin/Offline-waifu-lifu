// A visual novel's pictures and sounds are inside its story file. They are laid
// out as files of their own while it is played, so the screen can read them.
(function (g) {
  'use strict';
  const fs = g.__node['node:fs'];
  Object.assign(g.__api, {
    vnOpen(id, dir) {
      const story = g.__api.vnStory(id);
      fs.rmSync(dir, { recursive: true, force: true });
      fs.mkdirSync(dir, { recursive: true });
      const put = (name, base64) => {
        const file = `${dir}/${name}`;
        fs.writeFileSync(file, Buffer.from(base64, 'base64'));
        return file;
      };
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
      fs.rmSync(dir, { recursive: true, force: true });
    },
  });
})(globalThis);
