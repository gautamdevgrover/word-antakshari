import { renderOgImage } from "../lib/ogImage";

export const alt = "Word Antakshari — Live Multiplayer English Word-Chain Arcade";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function OpenGraphImage() {
  return renderOgImage();
}
