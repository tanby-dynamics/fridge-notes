# Design

## Font

The logo lettering is set in [Fredoka](https://fonts.google.com/specimen/Fredoka), SemiBold (600), with letter spacing of about -0.01em.

- **In the logo:** the lettering in `branding/logo.svg` and `branding/logo-dark.svg` is converted to outlines, so the font doesn't need to be installed to display it.
- **For other text:** to match the logo, such as in app headings, use Fredoka at weight 600 with the same letter spacing. The app bundles it through `@fontsource/fredoka`, and its `heading` utility (`web/src/index.css`) sets it.
- **Licence:** SIL Open Font License 1.1, which allows commercial use and bundling with the app. Include the licence text if you bundle the font files: the app ships it as `web/public/fonts/Fredoka-OFL.txt`.
