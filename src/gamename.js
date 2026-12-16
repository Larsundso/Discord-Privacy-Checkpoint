// One normalisation shared by the IGDB snapshot script and the browser, so names compare equal.
export const normalize = (name) => name
  .replace(/[™®©℠]/g, '') // before NFKD, which would turn ™ into the letters "TM"
  .normalize('NFKD').replace(/[̀-ͯ]/g, '') // strip accents
  .toLowerCase()
  .replace(/&/g, ' and ')
  .replace(/[^a-z0-9]+/g, ' ')
  .trim();

// Discord's detected names carry extras IGDB leaves out: "(VR)", "Demo", "Playtest".
export const variants = (name) => {
  const base = normalize(name);
  const out = new Set([base]);
  out.add(normalize(name.replace(/\([^)]*\)/g, '')));
  out.add(base.replace(/ (demo|playtest|beta|early access)$/, ''));
  return [...out].filter(Boolean);
};
