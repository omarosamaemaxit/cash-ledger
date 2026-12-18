import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { Platform } from 'react-native';
import * as Store from 'expo-secure-store';

// Two palettes, same royal green identity. Every text-on-colour pair is checked at AA (4.5:1) or better.
// Light: white on #0B6B3A 6.61 · white on #07522C 9.32 · muted #54695C on #F5F7F5 5.49 · danger #9E2B1F on #FDECEA 6.51
// Dark:  text #ECF5EF on #0F1A15 16.01 · muted #A9BFB2 on #16241D 8.27 · white on #073B21 12.68
//        white on #15854C 4.68 · accent #5FD39A on #16241D 8.64 · danger #FF9C8F on #3A1D18 7.60
export const palettes = {
  light: {
    base:'#F5F7F5', panel:'#FFFFFF', line:'#D5E3D9', text:'#10241A', muted:'#54695C',
    mint:'#0B6B3A', dark:'#FFFFFF', hero:'#0B6B3A', header:'#07522C', surface:'#F5F7F5',
    onGreenSoft:'#CDEBD9', tint:'#E4F2E9', title:'#FFFFFF',
    red:'#9E2B1F', redBg:'#FDECEA', redLine:'#F2C3BC',
    yellow:'#7A5B00', yellowBg:'#FFF6DA', yellowLine:'#E8D79A',
    backdrop:'rgba(6,26,16,0.55)', status:'light',
  },
  dark: {
    base:'#0F1A15', panel:'#16241D', line:'#2E4438', text:'#ECF5EF', muted:'#A9BFB2',
    mint:'#5FD39A', dark:'#0B1F14', hero:'#0D5C33', header:'#073B21', surface:'#0F1A15',
    onGreenSoft:'#B9E3CB', tint:'#17382A', title:'#FFFFFF',
    red:'#FF9C8F', redBg:'#3A1D18', redLine:'#6E332B',
    yellow:'#F2CE7E', yellowBg:'#332A16', yellowLine:'#6B5626',
    backdrop:'rgba(0,0,0,0.68)', status:'light',
  },
};

function build(c) {
  return {
    base:{ flex:1, backgroundColor:c.base, direction:'ltr' }, shell:{ flex:1, backgroundColor:c.header },
    content:{ flex:1, backgroundColor:c.surface },
    frame:{ flex:1, width:'100%', maxWidth:610, alignSelf:'center' }, scroll:{ flexGrow:1, padding:18, paddingBottom:28, gap:14 }, rtl:{ textAlign:'right', writingDirection:'rtl' },
    header:{ flexDirection:'row-reverse', alignItems:'center', justifyContent:'space-between', paddingHorizontal:20, paddingTop:9, paddingBottom:12, gap:8, backgroundColor:c.header }, wordmark:{ alignItems:'flex-end', gap:3, flex:1 }, over:{ color:c.onGreenSoft, fontSize:13, fontWeight:'700' }, title:{ color:c.title, fontSize:28, fontWeight:'800' }, sectionTitle:{color:c.text,fontSize:19,fontWeight:'800'},
    copy:{color:c.text,fontSize:15,lineHeight:23}, muted:{color:c.muted,fontSize:13,lineHeight:20}, heroMuted:{color:c.onGreenSoft,fontSize:13,lineHeight:20}, small:{color:c.muted,fontSize:12,lineHeight:19}, label:{color:c.text,fontSize:15,fontWeight:'700'},
    hero:{padding:22,backgroundColor:c.hero,borderRadius:24,gap:7,borderWidth:1,borderColor:c.header}, big:{fontSize:36,lineHeight:49,fontWeight:'800',color:'#FFFFFF',textAlign:'right',fontVariant:['tabular-nums']},
    card:{backgroundColor:c.panel,borderColor:c.line,borderWidth:1,borderRadius:18,padding:15,gap:10}, grid:{ flexDirection:'row-reverse', flexWrap:'wrap', gap:10 }, account:{width:'48%',flexGrow:1,minHeight:94,justifyContent:'space-between'},
    horizontal:{ flexDirection:'row-reverse', gap:8, alignItems:'center' }, spread:{justifyContent:'space-between'}, wrap:{flexWrap:'wrap'}, fill:{flex:1},
    button:{ minHeight:46, borderRadius:12, backgroundColor:c.mint, paddingHorizontal:14, paddingVertical:10, justifyContent:'center', alignItems:'center' }, secondary:{ backgroundColor:c.panel, borderWidth:1, borderColor:c.line }, danger:{backgroundColor:c.redBg,borderColor:c.redLine,borderWidth:1}, buttonText:{fontWeight:'800',fontSize:14,lineHeight:21,color:c.dark,textAlign:'center'}, inverse:{color:c.mint}, dangerText:{color:c.red}, disabled:{opacity:0.55}, pressed:{opacity:0.77}, compact:{minHeight:40,paddingHorizontal:10},
    tabs:{flexDirection:'row-reverse',gap:3,borderTopWidth:1,borderColor:c.line,padding:8,backgroundColor:c.panel},tab:{flex:1,minHeight:48,borderRadius:12,alignItems:'center',justifyContent:'center',paddingHorizontal:3},tabActive:{backgroundColor:c.tint},tabText:{color:c.muted,fontSize:12,fontWeight:'700',textAlign:'center'},tabTextActive:{color:c.mint},
    field:{gap:6}, input:{minHeight:48,borderRadius:12,borderWidth:1,borderColor:c.line,backgroundColor:c.panel,color:c.text,fontSize:16,paddingHorizontal:12,paddingVertical:9,textAlign:'right'}, note:{minHeight:84,textAlignVertical:'top'}, selected:{backgroundColor:c.tint,borderColor:c.mint},
    error:{ backgroundColor:c.redBg,borderColor:c.redLine,borderWidth:1,padding:13,borderRadius:12,gap:8 }, warning:{ backgroundColor:c.yellowBg,borderColor:c.yellowLine,borderWidth:1,padding:11,borderRadius:12,gap:8 }, alertText:{color:c.red,fontSize:14,lineHeight:21}, warnText:{color:c.yellow,fontSize:13,lineHeight:20},
    listRow:{backgroundColor:c.panel,borderWidth:1,borderColor:c.line,borderRadius:16,padding:13,gap:7},amount:{fontSize:19,fontWeight:'800',fontVariant:['tabular-nums'],textAlign:'left'},in:{color:c.mint},out:{color:c.red},
    badge:{borderRadius:15,paddingHorizontal:8,paddingVertical:3,fontSize:11,fontWeight:'800',color:c.mint,backgroundColor:c.tint,textAlign:'right'},
    modal:{flex:1,justifyContent:'center',padding:20,backgroundColor:c.backdrop}, modalCard:{width:'100%',maxWidth:450,alignSelf:'center',backgroundColor:c.panel,padding:18, borderColor:c.line,borderWidth:1,borderRadius:22,gap:14},
    preview:{width:70,height:61,borderRadius:10,backgroundColor:c.base}, receipt:{width:'100%',height:290,backgroundColor:c.base,borderRadius:12},
  };
}

const sheets = { light: build(palettes.light), dark: build(palettes.dark) };
const STORAGE_KEY = 'cashLedger.theme.v1';
const ThemeContext = createContext(null);

async function readSaved() {
  try {
    if (Platform.OS === 'web') return typeof localStorage === 'undefined' ? null : localStorage.getItem(STORAGE_KEY);
    return await Store.getItemAsync(STORAGE_KEY);
  } catch { return null; }
}
function writeSaved(mode) {
  try {
    if (Platform.OS === 'web') { if (typeof localStorage !== 'undefined') localStorage.setItem(STORAGE_KEY, mode); return; }
    void Store.setItemAsync(STORAGE_KEY, mode);
  } catch {}
}

export function ThemeProvider({ children }) {
  const [mode, setMode] = useState('dark');
  useEffect(() => {
    let live = true;
    readSaved().then(saved => { if (live && (saved === 'light' || saved === 'dark')) setMode(saved); });
    return () => { live = false; };
  }, []);
  const change = useCallback(next => { const m = next === 'light' ? 'light' : 'dark'; setMode(m); writeSaved(m); }, []);
  const toggle = useCallback(() => change(mode === 'light' ? 'dark' : 'light'), [mode, change]);
  const value = useMemo(() => ({ mode, c: palettes[mode], s: sheets[mode], setMode: change, toggle }), [mode, change, toggle]);
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme() {
  const value = useContext(ThemeContext);
  if (!value) throw new Error('ThemeProvider is missing');
  return value;
}
