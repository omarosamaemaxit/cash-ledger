import { StyleSheet } from 'react-native';
// Royal green palette. Every text-on-colour pair is checked at AA (4.5:1) or better:
// white on primary #0B6B3A 6.61:1 · white on header #07522C 9.32:1 · muted #54695C on surface 5.49:1
// green on tint #E4F2E9 5.72:1 · danger #9E2B1F on #FDECEA 6.51:1 · warning #7A5B00 on #FFF6DA 5.85:1
export const c = {
  base:'#F5F7F5', panel:'#FFFFFF', line:'#D5E3D9', text:'#10241A', muted:'#54695C',
  mint:'#0B6B3A', dark:'#FFFFFF', hero:'#0B6B3A', header:'#07522C', surface:'#F5F7F5',
  onGreenSoft:'#CDEBD9', tint:'#E4F2E9',
  red:'#9E2B1F', redBg:'#FDECEA', redLine:'#F2C3BC',
  yellow:'#7A5B00', yellowBg:'#FFF6DA', yellowLine:'#E8D79A',
};
export const s = StyleSheet.create({
  base:{ flex:1, backgroundColor:c.base, direction:'ltr' }, shell:{ flex:1, backgroundColor:c.header },
  content:{ flex:1, backgroundColor:c.surface },
  frame:{ flex:1, width:'100%', maxWidth:610, alignSelf:'center' }, scroll:{ flexGrow:1, padding:18, paddingBottom:28, gap:14 }, rtl:{ textAlign:'right', writingDirection:'rtl' },
  header:{ flexDirection:'row-reverse', alignItems:'center', justifyContent:'space-between', paddingHorizontal:20, paddingTop:9, paddingBottom:12, gap:8, backgroundColor:c.header }, wordmark:{ alignItems:'flex-end', gap:3, flex:1 }, over:{ color:c.onGreenSoft, fontSize:13, fontWeight:'700' }, title:{ color:'#FFFFFF', fontSize:28, fontWeight:'800' }, sectionTitle:{color:c.text,fontSize:19,fontWeight:'800'},
  copy:{color:c.text,fontSize:15,lineHeight:23}, muted:{color:c.muted,fontSize:13,lineHeight:20}, heroMuted:{color:c.onGreenSoft,fontSize:13,lineHeight:20}, small:{color:c.muted,fontSize:12,lineHeight:19}, label:{color:c.text,fontSize:15,fontWeight:'700'},
  hero:{padding:22,backgroundColor:c.hero,borderRadius:24,gap:7,borderWidth:1,borderColor:c.header}, big:{fontSize:36,lineHeight:49,fontWeight:'800',color:'#FFFFFF',textAlign:'right',fontVariant:['tabular-nums']},
  card:{backgroundColor:c.panel,borderColor:c.line,borderWidth:1,borderRadius:18,padding:15,gap:10}, grid:{ flexDirection:'row-reverse', flexWrap:'wrap', gap:10 }, account:{width:'48%',flexGrow:1,minHeight:94,justifyContent:'space-between'},
  horizontal:{ flexDirection:'row-reverse', gap:8, alignItems:'center' }, spread:{justifyContent:'space-between'}, wrap:{flexWrap:'wrap'}, fill:{flex:1},
  button:{ minHeight:46, borderRadius:12, backgroundColor:c.mint, paddingHorizontal:14, paddingVertical:10, justifyContent:'center', alignItems:'center' }, secondary:{ backgroundColor:c.panel, borderWidth:1, borderColor:c.line }, danger:{backgroundColor:c.redBg,borderColor:c.redLine,borderWidth:1}, buttonText:{fontWeight:'800',fontSize:14,lineHeight:21,color:c.dark,textAlign:'center'}, inverse:{color:c.mint}, dangerText:{color:c.red}, disabled:{opacity:0.55}, pressed:{opacity:0.77},
  tabs:{flexDirection:'row-reverse',gap:3,borderTopWidth:1,borderColor:c.line,padding:8,backgroundColor:c.panel},tab:{flex:1,minHeight:48,borderRadius:12,alignItems:'center',justifyContent:'center',paddingHorizontal:3},tabActive:{backgroundColor:c.tint},tabText:{color:c.muted,fontSize:12,fontWeight:'700',textAlign:'center'},tabTextActive:{color:c.mint},
  field:{gap:6}, input:{minHeight:48,borderRadius:12,borderWidth:1,borderColor:c.line,backgroundColor:c.panel,color:c.text,fontSize:16,paddingHorizontal:12,paddingVertical:9,textAlign:'right'}, note:{minHeight:84,textAlignVertical:'top'}, selected:{backgroundColor:c.tint,borderColor:c.mint},
  error:{ backgroundColor:c.redBg,borderColor:c.redLine,borderWidth:1,padding:13,borderRadius:12,gap:8 }, warning:{ backgroundColor:c.yellowBg,borderColor:c.yellowLine,borderWidth:1,padding:11,borderRadius:12,gap:8 }, alertText:{color:c.red,fontSize:14,lineHeight:21}, warnText:{color:c.yellow,fontSize:13,lineHeight:20},
  listRow:{backgroundColor:c.panel,borderWidth:1,borderColor:c.line,borderRadius:16,padding:13,gap:7},amount:{fontSize:19,fontWeight:'800',fontVariant:['tabular-nums'],textAlign:'left'},in:{color:c.mint},out:{color:c.red},
  badge:{borderRadius:15,paddingHorizontal:8,paddingVertical:3,fontSize:11,fontWeight:'800',color:c.mint,backgroundColor:c.tint,textAlign:'right'},
  modal:{flex:1,justifyContent:'center',padding:20,backgroundColor:'rgba(6,26,16,0.55)'}, modalCard:{width:'100%',maxWidth:450,alignSelf:'center',backgroundColor:c.panel,padding:18, borderColor:c.line,borderWidth:1,borderRadius:22,gap:14},
  preview:{width:70,height:61,borderRadius:10,backgroundColor:c.base}, receipt:{width:'100%',height:290,backgroundColor:c.base,borderRadius:12},
});
