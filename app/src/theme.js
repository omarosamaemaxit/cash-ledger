import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { Platform, useColorScheme, useWindowDimensions, View } from 'react-native';
import * as Store from 'expo-secure-store';
import { LANGS, money, translate } from './strings.js';
import { errorKey } from './contract.mjs';
import { ACCENTS, DEFAULT_ACCENT, accentFor, isAccent } from './palette.js';

// Two structural palettes: the surfaces, text and the semantic red/amber stay put in both modes.
// The colour the app is painted with (mint, hero, header, tint, onGreenSoft, dark) comes from the
// accent picked in Settings — see palette.js, where every pair is checked at AA (4.5:1) or better.
export const palettes = {
  light: {
    base:'#F5F7F5', panel:'#FFFFFF', line:'#D5E3D9', text:'#10241A', muted:'#54695C',
    surface:'#F5F7F5', title:'#FFFFFF',
    red:'#9E2B1F', redBg:'#FDECEA', redLine:'#F2C3BC',
    yellow:'#7A5B00', yellowBg:'#FFF6DA', yellowLine:'#E8D79A',
    backdrop:'rgba(6,26,16,0.55)', status:'dark',
  },
  dark: {
    base:'#0F1A15', panel:'#16241D', line:'#2E4438', text:'#ECF5EF', muted:'#A9BFB2',
    surface:'#0F1A15', title:'#FFFFFF',
    red:'#FF9C8F', redBg:'#3A1D18', redLine:'#6E332B',
    yellow:'#F2CE7E', yellowBg:'#332A16', yellowLine:'#6B5626',
    backdrop:'rgba(0,0,0,0.68)', status:'light',
  },
};

export function paletteFor(mode, accent) {
  const base = palettes[mode === 'dark' ? 'dark' : 'light'];
  return { ...base, ...accentFor(accent, mode) };
}

// `dense` is a wide screen: a laptop is not a phone, so the type and the spacing come down a step
// and the chart gets the height a desktop has room for. The phone keeps every number below.
function build(c, rtl, dense = false) {
  const start = rtl ? 'right' : 'left';
  const end = rtl ? 'left' : 'right';
  const row = rtl ? 'row-reverse' : 'row';
  const k = dense ? 0.84 : 1;
  const px = n => Math.round(n * k);
  return {
    base:{ flex:1, backgroundColor:c.base, direction: rtl ? 'rtl' : 'ltr' }, shell:{ flex:1, backgroundColor:c.surface },
    content:{ flex:1, backgroundColor:c.surface },
    frame:{ flex:1, width:'100%', maxWidth:610, alignSelf:'center' }, wideFrame:{ maxWidth:1020 },
    scroll:{ flexGrow:1, padding:18, paddingBottom:28, gap:14 }, wideScroll:{ paddingHorizontal:26, gap:16 },
    rtl:{ textAlign:start, writingDirection: rtl ? 'rtl' : 'ltr' },
    header:{ flexDirection:row, alignItems:'center', justifyContent:'space-between', paddingHorizontal:20, paddingTop:9, paddingBottom:12, gap:8, backgroundColor:c.header }, wordmark:{ alignItems: rtl ? 'flex-end' : 'flex-start', gap:3, flex:1 }, over:{ color:c.onGreenSoft, fontSize:13, fontWeight:'700' }, title:{ color:c.title, fontSize:dense?22:28, fontWeight:'800' }, sectionTitle:{color:c.text,fontSize:dense?17:19,fontWeight:'800'},
    copy:{color:c.text,fontSize:dense?14:15,lineHeight:dense?22:23}, muted:{color:c.muted,fontSize:13,lineHeight:20}, heroMuted:{color:c.onGreenSoft,fontSize:13,lineHeight:20}, small:{color:c.muted,fontSize:12,lineHeight:19}, label:{color:c.text,fontSize:15,fontWeight:'700'},
    hero:{padding:dense?18:22,backgroundColor:c.hero,borderRadius:dense?20:24,gap:7,borderWidth:1,borderColor:c.header}, big:{fontSize:dense?30:36,lineHeight:dense?40:49,fontWeight:'800',color:'#FFFFFF',textAlign:start,fontVariant:['tabular-nums']},
    card:{backgroundColor:c.panel,borderColor:c.line,borderWidth:1,borderRadius:dense?16:18,padding:dense?14:15,gap:dense?9:10}, grid:{ flexDirection:row, flexWrap:'wrap', gap:10 }, account:{width:'48%',flexGrow:1,minHeight:dense?80:94,justifyContent:'space-between'}, accountWide:{width:'23%',flexGrow:1},
    horizontal:{ flexDirection:row, gap:8, alignItems:'center' }, spread:{justifyContent:'space-between'}, wrap:{flexWrap:'wrap'}, fill:{flex:1},
    columns:{ flexDirection:row, gap:16, alignItems:'flex-start' }, column:{ flex:1, gap:14, minWidth:0 },
    button:{ minHeight:dense?42:46, borderRadius:12, backgroundColor:c.mint, paddingHorizontal:14, paddingVertical:dense?8:10, justifyContent:'center', alignItems:'center' }, secondary:{ backgroundColor:c.panel, borderWidth:1, borderColor:c.line }, danger:{backgroundColor:c.redBg,borderColor:c.redLine,borderWidth:1}, buttonText:{fontWeight:'800',fontSize:14,lineHeight:21,color:c.dark,textAlign:'center'}, inverse:{color:c.mint}, dangerText:{color:c.red}, disabled:{opacity:0.55}, pressed:{opacity:0.77}, compact:{minHeight:40,paddingHorizontal:10},
    tabs:{flexDirection:row,gap:3,borderTopWidth:1,borderColor:c.line,padding:8,backgroundColor:c.panel, justifyContent:'center'},
    bell:{minHeight:34,paddingHorizontal:10,borderRadius:10,borderWidth:1,borderColor:'rgba(255,255,255,0.35)',backgroundColor:'rgba(255,255,255,0.12)',alignItems:'center',justifyContent:'center'},
    bellOn:{backgroundColor:c.mint,borderColor:c.mint},
    bellText:{color:'#FFFFFF',fontSize:12,fontWeight:'800',textAlign:'center'},
    bellTextOn:{color:c.dark},
    // On a wide screen the bar is the bottom of the column, not a slab under it: it keeps the page's
    // surface, lines up with the cards above it, and stops reading as a band running off the edge.
    tabsWide:{backgroundColor:c.surface, paddingHorizontal:26, paddingBottom:12, paddingTop:10},
    tabsInner:{flexDirection:row, gap:3, width:'100%', maxWidth:1020},
    // A wide window is a desktop program, not a stretched phone: navigation is a column of its own
    // on the leading edge (the right, in Arabic), and the ledger sits beside it.
    // The shell follows the text direction: in Arabic the navigation sits on the right, in English
    // on the left, and the workspace takes the other side. Children are always rendered
    // navigation-then-workspace; row-reverse is what puts the navigation first on the right.
    desktop:{flex:1, flexDirection: rtl?'row-reverse':'row', direction:'ltr', backgroundColor:c.surface},
    sideNav:{width:dense?228:248, backgroundColor:c.panel, borderColor:c.line, paddingVertical:18, paddingHorizontal:12, gap:4, ...(rtl?{borderLeftWidth:1}:{borderRightWidth:1})},
    sideBrand:{paddingHorizontal:10, paddingBottom:16, gap:2},
    navItem:{flexDirection:'row', alignItems:'center', gap:10, minHeight:44, borderRadius:12, paddingHorizontal:12},
    navItemActive:{backgroundColor:c.tint},
    navText:{fontSize:14, fontWeight:'700', color:c.muted, textAlign:'start'},
    navTextActive:{color:c.mint, fontWeight:'800'},
    sideFoot:{marginTop:'auto', paddingHorizontal:10, paddingTop:14, gap:2, borderTopWidth:1, borderColor:c.line},
    workspace:{flex:1, minWidth:0},
    // Home on a wide screen: the ledger's own numbers on one side, what moved on the other.
    homeGrid:{flexDirection:'row', gap:18, alignItems:'flex-start'},
    homeMain:{flex:1.45, minWidth:0, gap:14},
    homeSide:{flex:1, minWidth:0, gap:14},
    tab:{flex:1,minHeight:dense?42:48,borderRadius:12,alignItems:'center',justifyContent:'center',paddingHorizontal:3},tabActive:{backgroundColor:c.tint},tabText:{color:c.muted,fontSize:12,fontWeight:'700',textAlign:'center'},tabTextActive:{color:c.mint},
    field:{gap:6}, swatchWrap:{alignItems:'center',gap:5,paddingVertical:7,paddingHorizontal:9,borderRadius:16,borderWidth:1,borderColor:'transparent'}, swatchOn:{borderColor:c.mint,backgroundColor:c.tint},
    swatch:{width:40,height:40,borderRadius:20,alignItems:'center',justifyContent:'center',borderWidth:1,borderColor:c.line}, swatchTick:{fontSize:17,fontWeight:'800'},
    swatchName:{fontSize:12,fontWeight:'700',color:c.muted}, swatchNameOn:{color:c.mint},
    chartRow:{flexDirection:'row', alignItems:'flex-end', gap:3, paddingTop:6}, chartRowRtl:{flexDirection:'row-reverse'},
    chartCol:{flex:1, alignItems:'center', gap:4, minWidth:0},
    chartBars:{flexDirection:'row', alignItems:'flex-end', justifyContent:'center', gap:2, height:dense?200:108, width:'100%'},
    chartBar:{width:'38%', maxWidth:dense?20:14, minWidth:2, borderTopLeftRadius:4, borderTopRightRadius:4},
    chartLabelBox:{height:28, alignItems:'center', alignSelf:'stretch'},
    chartLabel:{fontSize:dense?10:9, lineHeight:dense?15:14, textAlign:'center', width:dense?72:64}, chartYear:{fontSize:8, lineHeight:11, textAlign:'center'},
    input:{minHeight:dense?44:48,borderRadius:12,borderWidth:1,borderColor:c.line,backgroundColor:c.panel,color:c.text,fontSize:dense?15:16,paddingHorizontal:12,paddingVertical:dense?8:9,textAlign:start}, note:{minHeight:84,textAlignVertical:'top'}, selected:{backgroundColor:c.tint,borderColor:c.mint},
    error:{ backgroundColor:c.redBg,borderColor:c.redLine,borderWidth:1,padding:13,borderRadius:12,gap:8 }, warning:{ backgroundColor:c.yellowBg,borderColor:c.yellowLine,borderWidth:1,padding:11,borderRadius:12,gap:8 }, alertText:{color:c.red,fontSize:14,lineHeight:21}, warnText:{color:c.yellow,fontSize:13,lineHeight:20},
    listRow:{backgroundColor:c.panel,borderWidth:1,borderColor:c.line,borderRadius:16,padding:dense?12:13,gap:7},
    // A wide screen has room beside the entry, not above it: the amount, the facts and the
    // buttons sit on one line instead of stacking into a tall, half-empty card.
    listRowWide:{flexDirection:'row',alignItems:'center',flexWrap:'wrap',gap:18,paddingVertical:12},
    rowHead:{minWidth:110,gap:4,alignItems:'flex-start'},
    rowFacts:{flex:1,minWidth:150,gap:4},rowFactsStack:{gap:7},
    // The buttons keep their own line when the card is narrow (an entry in the home column, or
    // English labels, which are longer than the Arabic ones), instead of running off the card.
    rowActions:{flexShrink:1,flexGrow:0,justifyContent:'flex-end',maxWidth:'100%'},amount:{fontSize:19,fontWeight:'800',fontVariant:['tabular-nums'],textAlign:end},in:{color:c.mint},out:{color:c.red},
    badge:{borderRadius:15,paddingHorizontal:8,paddingVertical:3,fontSize:11,fontWeight:'800',color:c.mint,backgroundColor:c.tint,textAlign:start},
    modal:{flex:1,justifyContent:'center',padding:20,backgroundColor:c.backdrop}, modalCard:{width:'100%',maxWidth:450,alignSelf:'center',backgroundColor:c.panel,padding:18, borderColor:c.line,borderWidth:1,borderRadius:22,gap:14},
    preview:{width:70,height:61,borderRadius:10,backgroundColor:c.base}, receipt:{width:'100%',height:290,backgroundColor:c.base,borderRadius:12},
    // A document page fills the card's width at its own proportions, instead of sitting at its
    // intrinsic size in the middle of a wide, empty box.
    docPage:{width:'100%',backgroundColor:c.base,borderRadius:12},
  };
}

// A style sheet per mode, language and accent, built the first time it is asked for.
const sheets = new Map();
function sheetFor(mode, lang, accent, dense) {
  const key = mode + '|' + lang + '|' + accent + '|' + (dense ? 'wide' : 'phone');
  let sheet = sheets.get(key);
  if (!sheet) { sheet = build(paletteFor(mode, accent), lang === 'ar', dense); sheets.set(key, sheet); }
  return sheet;
}
const THEME_KEY = 'cashLedger.theme.v2', LANG_KEY = 'cashLedger.lang.v1', ACCENT_KEY = 'cashLedger.accent.v1';
const SettingsContext = createContext(null);

async function read(key) {
  try {
    if (Platform.OS === 'web') return typeof localStorage === 'undefined' ? null : localStorage.getItem(key);
    return await Store.getItemAsync(key);
  } catch { return null; }
}
function readSync(key) {
  try {
    if (Platform.OS !== 'web') return null;
    return typeof localStorage === 'undefined' ? null : localStorage.getItem(key);
  } catch { return null; }
}
function write(key, value) {
  try {
    if (Platform.OS === 'web') { if (typeof localStorage !== 'undefined') localStorage.setItem(key, value); return; }
    void Store.setItemAsync(key, value);
  } catch {}
}

const webMode = () => {
  const saved = Platform.OS === 'web' ? readSync(THEME_KEY) : null;
  return saved === 'light' || saved === 'dark' || saved === 'system' ? saved : 'system';
};
const webLang = () => {
  const saved = Platform.OS === 'web' ? readSync(LANG_KEY) : null;
  return LANGS.includes(saved) ? saved : 'ar';
};
const webAccent = () => {
  const saved = Platform.OS === 'web' ? readSync(ACCENT_KEY) : null;
  return isAccent(saved) ? saved : DEFAULT_ACCENT;
};

export function ThemeProvider({ children }) {
  const system = useColorScheme();
  // 700 is the same width the screens use to switch to their wide layout, so the type and the
  // layout change together rather than one arriving without the other.
  const dense = useWindowDimensions().width >= 700;
  const [mode, setMode] = useState(webMode);
  const [lang, setLangState] = useState(webLang);
  const [accent, setAccentState] = useState(webAccent);
  // Stored preference is read before the first frame so the app never paints the wrong theme or language.
  const [ready, setReady] = useState(Platform.OS === 'web');
  useEffect(() => {
    if (Platform.OS === 'web') return undefined;
    let live = true;
    Promise.all([read(THEME_KEY), read(LANG_KEY), read(ACCENT_KEY)]).then(([savedMode, savedLang, savedAccent]) => {
      if (!live) return;
      if (savedMode === 'light' || savedMode === 'dark' || savedMode === 'system') setMode(savedMode);
      if (LANGS.includes(savedLang)) setLangState(savedLang);
      if (isAccent(savedAccent)) setAccentState(savedAccent);
    }).finally(() => { if (live) setReady(true); });
    return () => { live = false; };
  }, []);
  const changeMode = useCallback(next => { const m = ['light','dark','system'].includes(next) ? next : 'system'; setMode(m); write(THEME_KEY, m); }, []);
  const changeLang = useCallback(next => { if (!LANGS.includes(next)) return; setLangState(next); write(LANG_KEY, next); }, []);
  const changeAccent = useCallback(next => { if (!isAccent(next)) return; setAccentState(next); write(ACCENT_KEY, next); }, []);
  const resolved = mode === 'system' ? (system === 'light' ? 'light' : 'dark') : mode;
  const rtl = lang === 'ar';
  const value = useMemo(() => {
    const t = (key, vars) => translate(lang, key, vars);
    const msg = v => (typeof v === 'string' && v ? t(v.startsWith('notice.') || v.startsWith('err.') ? v : errorKey(v)) : '');
    return { mode, resolved, dense, setMode: changeMode, lang, setLang: changeLang, accent, setAccent: changeAccent, accents: ACCENTS, rtl, c: paletteFor(resolved, accent), s: sheetFor(resolved, lang, accent, dense), t, msg, money: cents => money(cents, lang), count: n => new Intl.NumberFormat(lang === 'ar' ? 'ar-EG' : 'en-EG').format(n) };
  }, [mode, resolved, dense, changeMode, lang, changeLang, accent, changeAccent, rtl]);
  // One plain frame in the device's own surface colour while the stored preference loads, so no themed content paints wrong.
  if (!ready) return <View style={{ flex: 1, backgroundColor: paletteFor(system === 'light' ? 'light' : 'dark', accent).surface }} />;
  return <SettingsContext.Provider value={value}>{children}</SettingsContext.Provider>;
}

export function useTheme() {
  const value = useContext(SettingsContext);
  if (!value) throw new Error('ThemeProvider is missing');
  return value;
}
