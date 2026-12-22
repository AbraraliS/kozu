// Open the drawing page for a note or diary day on the web. The first save adds the picture to the page; later ones
// replace it. The drawing code loads only when it is used.
import type { EditorApi } from "../editor/core";
import * as session from "../lib/session";

export async function drawInto(api: { current: EditorApi | null }, id: string | undefined, url: string | null | undefined, fresh: (id: string, url: string) => void, fail: (m: string) => void) {
  const [{ openDraw, inkOnPhoto }, { readInk }] = await Promise.all([import("../editor/draw"), import("../editor/ink")]);
  let cur = id;
  try {
    let ink = id ? readInk(session.inkOf(id)) : null;
    if (!ink && url) ink = await inkOnPhoto(url);
    await openDraw({
      ink,
      onSave: (jpeg, next) => {
        try {
          const had = cur;
          cur = session.savePicture(cur, jpeg, next);
          fresh(cur, jpeg);
          if (had) api.current?.file(cur, jpeg); else api.current?.insert({ k: "p", text: cur, ink: true });
        } catch (e) { fail((e as Error).message); }
      },
      onClose: () => {},
    });
  } catch (e) { fail((e as Error).message || "Could not open the drawing."); }
}
