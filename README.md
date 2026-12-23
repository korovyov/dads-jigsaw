# Jigsaw

A jigsaw puzzle table for the iPad with pinch zoom, so puzzles of 1,000 pieces and more stay easy to see.

**Play:** https://korovyov.github.io/dads-jigsaw/

## Put it on an iPad

1. Open the link above in Safari.
2. Tap the Share button, then **Add to Home Screen** (it may be under **View More**).
3. Always play from the new icon. It opens full screen and keeps its own saved puzzles.

## What it does

- 27 built-in pictures, or any photo from the iPad, cut into anything from about 6 to 5,000 pieces
- Pinch to zoom, drag to move around, and pieces click together when they fit
- Edge pieces only, pick up several pieces at once, see the finished picture, turned pieces, table colours, a clock
- Saves by itself after every move, and works without Wi-Fi once a picture has been opened

Photos and progress stay on the device. Nothing is uploaded.

## Files

| File | What it is |
| --- | --- |
| `index.html`, `style.css` | The screens and how they look |
| `puzzle.js` | The game itself, plain JavaScript with no libraries |
| `pictures.js`, `pictures/` | The built-in pictures and their credits |
| `sw.js`, `manifest.webmanifest`, `icon-*.png` | Home Screen icon and playing offline |

## Picture credits

Every picture is public domain or Creative Commons. The photographer, licence and original page for each are listed in `pictures.js` and in the game under Help. Pictures were resized, and are cut into pieces by the game.
