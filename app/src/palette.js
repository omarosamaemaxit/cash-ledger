// The colour the app is painted with. A short list of presets rather than a free picker, because
// every pair here is checked at AA (4.5:1) or better in both modes — see test/palette.test.mjs.
// Each accent supplies the six keys the style sheet reads for colour: mint (the accent itself),
// hero and header (the two green bands), tint (soft accent background), onGreenSoft (muted text
// on those bands) and dark (text on a mint button).
export const DEFAULT_ACCENT = 'deep';

export const ACCENTS = [
  {
    // The colour he asked for by its own code. Its dark-mode accent is a lighter variant of the
    // same green, because the exact colour sits at 1.43:1 on the dark background and would vanish.
    id: 'deep', name: 'palette.deep',
    light: { mint:'#094507', hero:'#094507', header:'#073205', dark:'#FFFFFF', onGreenSoft:'#C7E7C6', tint:'#E0F0E0' },
    dark:  { mint:'#25B720', hero:'#0E650B', header:'#083C07', dark:'#0B1F0A', onGreenSoft:'#C0E4BE', tint:'#183617' },
  },
  {
    id: 'green', name: 'palette.green',
    light: { mint:'#0B6B3A', hero:'#0B6B3A', header:'#07522C', dark:'#FFFFFF', onGreenSoft:'#CDEBD9', tint:'#E4F2E9' },
    dark:  { mint:'#5FD39A', hero:'#0D5C33', header:'#073B21', dark:'#0B1F14', onGreenSoft:'#B9E3CB', tint:'#17382A' },
  },
  {
    id: 'teal', name: 'palette.teal',
    light: { mint:'#1C6961', hero:'#195E57', header:'#154E48', dark:'#FFFFFF', onGreenSoft:'#CAE2E0', tint:'#E2EEED' },
    dark:  { mint:'#20B1A2', hero:'#1B5550', header:'#0F3330', dark:'#0B1E1C', onGreenSoft:'#C1E1DE', tint:'#193431' },
  },
  {
    id: 'blue', name: 'palette.blue',
    light: { mint:'#215DAD', hero:'#1D549B', header:'#184681', dark:'#FFFFFF', onGreenSoft:'#C8D4E4', tint:'#E1E7EF' },
    dark:  { mint:'#64A1EF', hero:'#16345A', header:'#0C1E37', dark:'#0B131E', onGreenSoft:'#BECFE4', tint:'#172436' },
  },
  {
    id: 'indigo', name: 'palette.indigo',
    light: { mint:'#5449CF', hero:'#483CCB', header:'#3A2FB0', dark:'#FFFFFF', onGreenSoft:'#CCCAE2', tint:'#E3E2EE' },
    dark:  { mint:'#9B94EC', hero:'#201B55', header:'#120F33', dark:'#0D0B1E', onGreenSoft:'#C4C1E1', tint:'#1B1934' },
  },
  {
    id: 'purple', name: 'palette.purple',
    light: { mint:'#883BA8', hero:'#793597', header:'#652C7E', dark:'#FFFFFF', onGreenSoft:'#DACCE0', tint:'#EAE3ED' },
    dark:  { mint:'#C487DF', hero:'#422050', header:'#271230', dark:'#180B1E', onGreenSoft:'#D6C4DE', tint:'#2B1B31' },
  },
  {
    id: 'graphite', name: 'palette.graphite',
    light: { mint:'#555F6A', hero:'#4C555E', header:'#3F474E', dark:'#FFFFFF', onGreenSoft:'#D4D6D8', tint:'#E7E8E9' },
    dark:  { mint:'#93A0AC', hero:'#33383E', header:'#1E2125', dark:'#0B141E', onGreenSoft:'#CED1D4', tint:'#242629' },
  },
];

export function isAccent(id) {
  return ACCENTS.some(a => a.id === id);
}

export function accentFor(id, mode) {
  const found = ACCENTS.find(a => a.id === id) || ACCENTS.find(a => a.id === DEFAULT_ACCENT);
  return mode === 'dark' ? found.dark : found.light;
}
