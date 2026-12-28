# Design

## Dark mode

The app menu (the app icon left of the search box) has a Dark mode toggle, and ends with links to the website, <https://fridgenotes.tanbydynamics.co> (`site/`), and to GitHub Issues for support. Until the toggle is first used, the app follows the device's setting. Each browser keeps its own choice in `localStorage`; it isn't stored on the server. `web/src/theme.ts` puts a `dark` class on `<html>`, and Tailwind's `dark:` variant follows that class, not the device setting directly. So every colour class in the app needs a `dark:` counterpart beside it: white surfaces become `stone-900`, the page `stone-950`, and text and borders move to the other end of the stone scale. PDF exports never get the class, so they always print light.

## Font

The logo lettering is set in [Fredoka](https://fonts.google.com/specimen/Fredoka), SemiBold (600), with letter spacing of about -0.01em.

- **In the logo:** the lettering in `branding/logo.svg` and `branding/logo-dark.svg` is converted to outlines, so the font doesn't need to be installed to display it.
- **For other text:** to match the logo, such as in app headings, use Fredoka at weight 600 with the same letter spacing. The app bundles it through `@fontsource/fredoka`, and its `heading` utility (`web/src/index.css`) sets it.
- **Licence:** SIL Open Font License 1.1, which allows commercial use and bundling with the app. Include the licence text if you bundle the font files: the app ships it as `web/public/fonts/Fredoka-OFL.txt`.
