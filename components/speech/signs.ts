/** What the sign of a sound is set in. The page's own a means another sound, and it
    puts the marks of "ɔ̃" beside their letter, which these fonts don't. */
export const signs = (sign: string) =>
  "[font-feature-settings:normal] " + (/\p{M}/u.test(sign.normalize("NFD")) ? "[font-family:'Noto_Sans','DejaVu_Sans','Segoe_UI',system-ui,sans-serif]" : "[font-family:system-ui,-apple-system,'Segoe_UI',Roboto,sans-serif]");
