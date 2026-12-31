/**
 * Stories that go on in one another, in reading order and without the publisher. Mostly one series by one writer, with the event
 * that its story runs through. A story can be in two: Battle of the Atom comes between the parts of two X-Men series.
 */
export const CHAINS: Record<'marvel' | 'dc', string[]> = {
  marvel: [
    'usm1 usm1b usm1c usm usix usmb usm3 usm3b usm3c usm4 usm4b usm4c dosm miles1 miles2 miles3 miles3b milesm milesm2 milesm3 ahm1 ahm1b ahm2 ahm2b',
    'uxm1 uxm1b uxm2 uxm2b uwar uxm2c', 'jms jms2 jms2b jms2c jms3 jms3b jms4 omd bnd bndb bndc bndd bnde bndf slott slottb slottc slottd ssm ssmb ssmc',
    'ddb ddb1b ddb2 ddb2b ddb3 ddb3b ddbru ddbru2 ddbru3', 'newx newx2 newx3', 'alias alias2 alias3', 'ult1 ult1b ult2 ult2b', 'wff wffb wffc', 'pmax pmaxb pmaxc pmaxd pmaxe', 'supp supp2',
    'axm axmb axmc', 'wsol dcap reborn cap602 cap611', 'bna1 bna1b bna1c bna2 bna3 bna3b', 'x23a x23b', 'xf1 xf2 messc xf3 xf4 xf5 xf6 xf7 xf8', 'messc messw secc', 'pwj pwj2', 'ironf ironfb', 'annih conq gotg08 gotg08b timp',
    'nova07 nova07b nova07c timp', 'iim1 iimw iimd', 'dp1 dp2 dp3 dp4 dp5', 'sw swb swc', 'drff ff1 ff1b ff1c ff2 ff2b ff2c', 'pmj pmj2', 'shield shield2', 'uxf uxfb uxfc', 'loki lokib laa', 'prucka pzone',
    'ddwaid ddwaidb ddwaidc ddwaid2 ddwaid2b', 'hawk hawkb', 'thor thor12 thor14 mthor mthorb mthorc thor18 wotr kthor', 'anxm bota anx2 anx3 anx4', 'uxr1 bota uxr2 uxr3', 'av1 av1b av2 av3 SW', 'rem1 cap', 'msm msmb msm3 msm4 msm5',
    'asmww asmclone asmosb asmse asm32 asmfall asmvi rg', 's99a s99b s99c', 'usg1 usg2 usg3 usg4 usg5', 'silk1 silk2', 'gwen gwen2 gwen2b gwen3', 'strange strangeb', 'csam1 csam2', 'csr1 semp', 'ewu1 ewu2', 'bp1 bp2 bp3 bp4', 'specs specsb', 'runa run1 run2 run3', 'venom venomb venom2 kib',
    'ihulk ihulkb ihulkc ihulkd', 'nsa1 nsa2 e99 nsa3 nsa4 nsa5', 'dd dd2 dd3 ddend ddrf', 'hox hickx hickx2 inferno', 'bwid bwid2', 'im20 im20b', 'mk21 mk21b mk21c', 'immx sos immx2', 'xred sos xred2', 'ff22 ff22c ff22b', 'ithor ithorb',
    'us1 us2 us3 us4', 'bx1 bx2 bx3 bx4', 'ux1 ux2 ux3', 'ul1 ul2 ul3', 'w1 w2',
  ],
  dc: [
    'tlh dv tlhw', 'plan plan2', 'cw1 cw2 cw3', 'gc gcb gcc gcd gc37', 'pe sbsg sb2 sbv', 'sb3 sbm', 'sfk sb5 sbd', 'wwr1 wwr2 wwr3', 'wyo wyb', 'hush h2',
    'gl1a glnf glrv glw gl1 glal gl2a glrr glao gl2 glbd gl3 gl4 glbh glend', 'glrc glc1 glc2 glc3 glc4 glc5 glc6', 'jsa jsab jsac', 'sx1 sx2 sx3 sx4', 'gm1 gm1b rip fc gm2 gm2b inc1 inc2 inc3', 'rr1 rr2 rr3', 'bgs1 bgs2', 'gcs1 gcs2',
    'frb fl FP', 'jl1 tw fe dw', 'ss1 ss1b ss1c ss2 ss2b', 'wwa wwb wwc', 'fm fmb', 'bnr bnrb bnrc bnrd', 'aqua aqb aqc', 'am1 rot am2', 'st1 rot', 'eleg bwo1 bwo2', 'nwh1 nwh2 nwh3 gr1 gr2', 'arrow2 arrow2b',
    'tk tk2 tkb tkc tkd tkd2 tkd3 bcw', 'spr sprb sprc sprd', 'fw fw2 fwb fwb2 fwc fwd fwe fwf fwg', 'reb but dc', 'met dm', 'wk cwk bwk', 'jls jlsa jlsb jlsc', 'jty1 jty2', 'fa fab fac', 'nw nw2 nwb nwc', 'wws wws2',
    'wf wf2 wfb wfc wfd', 'fs bz2 bz3 bz4 bz5 bz6', 'noc noc2 noc3', 'su1 su2 su3 su4 su5 su6 su7 su8', 'byo byd', 'jlu jlub',
    'ab1 ab2 ab3 ab4 ab5', 'aw1 aw2 aw3 aws4', 'as1 as2 as3 asn', 'af1 af2 afg', 'mm mm2', 'ag1 ag2 agg',
  ],
};

/** The stories right before and right after one. One you removed is stepped over. */
export function around(id: string, gone: (id: string) => boolean = () => false) {
  const publisher = id.split('-')[0];
  const step = (by: number) => [...new Set((CHAINS[publisher as 'marvel' | 'dc'] ?? []).flatMap((c) => {
    const list = c.split(' ').map((k) => `${publisher}-${k}`);
    let at = list.indexOf(id);
    if (at < 0) return [];
    do at += by; while (list[at] && gone(list[at]!));
    return list[at] ?? [];
  }))];
  return { before: step(-1), after: step(1) };
}
