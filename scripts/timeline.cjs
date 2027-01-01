// Turns the data files of the "Timeline - Marvel and DC" artifact into server/timeline-data.ts, issue by issue and without editions.
// node scripts/timeline.cjs <folder with the artifact's marvel.js and dc.js> server/timeline-data.ts
const vm=require('vm'),fs=require('fs');const [,,from,out]=process.argv;
const c=vm.createContext({});c.window=c;for(const f of ['marvel.js','dc.js'])vm.runInContext(fs.readFileSync(from+'/'+f,'utf8'),c,{timeout:2000});
const TL=vm.runInContext('TL',c);
const text=t=>t.replace(/<[^>]+>/g,'').replace(/&amp;/g,'&').replace(/&nbsp;/g,' ').trim();
// "Batman (Omnibus by Scott Snyder, Vol. 1), Court of Owls" becomes "Batman, Court of Owls". Which book it came in is left out, and the author only helps to number the parts.
const titles=t=>{const bare=text(t).replace(/\((?:Omnibus|Ultimate Collection|Rebirth) by ([^,)]+)(?:, Vol\. \d+)?\)/g,'by $1').replace(/ ?\((?:Omnibus, )?Vol\. \d+\)/g,'').replace(/ ?\(Omnibus\)/g,'').replace(/ \(by ([^)]+)\)/g,' by $1').replace(/ \(Part (\d+)\)/g,'');
 const m=/^(?!Batman and Robin: Year One|Superman: Up|Flashpoint: Batman)([^,]+), (.+)$/.exec(bare);const named=m&&!/^continued/.test(m[2]);
 const [run,author='']=(named?m[1]:bare).split(/ by (?=[A-Z])/);const story=named&&m[2];
 const alone=!story||(!/ \/ /.test(story)&&story.toLowerCase().includes(run.toLowerCase()));
 return {title:!story?run:alone?story:`${run}, ${story}`,author,plain:alone}};
const note=t=>text(t).split(/(?<=[.!?])(?<!Vol\.)\s+/).filter(s=>!/same (book|omnibus|volume)|omnibus|this book|collection\b|\bvol\.|\bvolumes?\b|paperback|hardcover|the book\b|that book ends|collected|editions?\b|nothing is missing/i.test(s)).join(' ');
const years=s=>{const r=[...s.matchAll(/(\d{4})(?:–(\d{2,4}))?/g)].map(m=>[+m[1],m[2]?+(m[1].slice(0,4-m[2].length)+m[2]):+m[1]]);const lo=Math.min(...r.map(x=>x[0])),hi=/^(Since|From)/.test(s)?9999:Math.max(...r.map(x=>x[1]));return [lo,hi]};
const expand=s=>{const m=s.match(/^(\d+)–(\d+)$/);return m?Array.from({length:+m[2]-+m[1]+1},(_,i)=>String(+m[1]+i)):[s]};
const log=[];
// Short names in the artifact, as the series are really called.
const pre=(p,...l)=>Object.fromEntries(l.map(n=>[n,p+n]));
const RENAME={arrow2b:{'Futures End':'Green Arrow: Futures End'},gr1:{'Futures End':'Grayson: Futures End'},obd:pre('Batman: One Bad Day: ','Two-Face','The Penguin','Mr. Freeze','Catwoman','Bane','Clayface','Ra’s al Ghul'),mv:pre('The Multiversity: ','The Society of Super-Heroes','The Just','Pax Americana','Thunderworld Adventures','Guidebook','Mastermen','Ultra Comics'),fc:pre('Final Crisis: ','Superman Beyond','Submit'),jty2:pre('Batman: ','Fear State: Alpha','Fear State: Omega'),gm2b:pre('Batman: ','The Return of Bruce Wayne'),inc1:pre('Batman Incorporated: ','Leviathan Strikes'),wwr1:pre('Wonder Woman: ','The Hiketeia'),exo99:pre('Spider-Man 2099: ','Exodus Alpha','Exodus','Exodus Omega'),gl3:pre('Green Lantern: ','Emerald Warriors'),jls:pre('Justice League: ','No Justice'),cat:{Survive:'Cataclysm: Survive'},cwk:{'Von Freeze':'Batman: White Knight Presents: Von Freeze'},su2:pre('Superman: ','House of Brainiac Special')};
const parse=(iss,id)=>{let last={name:'',year:null,base:''};const list=[];
 for(const raw0 of text(iss).replace(/Year One, Dynamic Duos/,'Year One~ Dynamic Duos').replace(/Batman, Knight of/,'Batman~ Knight of').replace(/\(2015, second/,'(2015~ second').split(/, (?!\d{3},)/)){const raw=raw0.replace(/~/g,',');
  const m=raw.match(/^(.*?)\s*#(.+)$/);let name=m?m[1]:raw,num=m?m[2]:'1';num=num.replace('1,000,000','1000000');
  const y=name.match(/ \((\d{4})[^)]*\)$/);let year=y?+y[1]:null;if(y)name=name.slice(0,y.index);
  if(!name){name=last.name;year=last.year}
  else if(/^Annuals?$/.test(name)){name=last.base+' Annual';year=null}
  else if(/^Annual (\d{4})$/.test(name)){num=name.slice(7);name=last.base+' Annual';year=null}
  else if(/^(\d{4}) Annual$/.test(name)){year=+name.slice(0,4);name=last.base+' '+name}
  else if(/^Secret Files( and Origins)?( \d{4})?$|^Special$/.test(name)){name=last.base+' '+name.replace(' and ',' & ');year=null}
  else if(/^Ultimates Annual$/.test(name))year=null;
  else last.base=name;
  name=(RENAME[id]||{})[name]||name;if(!year){const k=list.find(i=>i.name==name&&i.year);if(k)year=k.year}
  last={name,year,base:last.base};list.push(...expand(num).map(n=>({name,year,n})))}
 for(let k=0;k<list.length;k++){const i=list[k];if(!/^\d+\.\d+$/.test(i.n))continue;const at=list.findIndex(o=>o.name==i.name&&o.year==i.year&&o.n==i.n.split('.')[0]);if(at>=0&&at<k-1){list.splice(k,1);list.splice(at+1,0,i)}}
 return list};
// Column names in the step-by-step orders, where they are shorter than the series.
const COL={conq:['Annihilation: Conquest – Starlord',['Nova',2007],'Annihilation: Conquest'],wok:['War of Kings',['Guardians of the Galaxy',2008],['Nova',2007]],jms3b:['Friendly Neighborhood Spider-Man','Marvel Knights Spider-Man',['Amazing Spider-Man',1999]],krak:['Fall of the House of X','Rise of the Powers of X',['X-Men: Forever',2024]],gl2:['Blackest Night','Green Lantern','Green Lantern Corps'],end:['Ultimate Endgame',['The Ultimates',2024]],su2:['Action Comics',['Superman',2023]]};
const key=i=>i.name+'|'+i.n;
const steps=(id,[cols,q],list)=>{const col=(COL[id]||cols).map(x=>Array.isArray(x)?{name:x[0],year:x[1]}:{name:x,year:(list.find(i=>i.name==x)||{}).year??null});const seq=[];
 for(const st of q.split('|')){const k=+st[0],s=st.slice(2);
  if(/^\d/.test(s))for(const n of expand(s))seq.push({...col[k],n});
  else{const m=s.match(/^(.*?) ?#(.+)$/);for(const n of expand(m[2])){const hit=list.find(i=>i.n==n&&(i.name==m[1]||i.name.endsWith(m[1])||m[1].endsWith(i.name)||(m[1]=='Annual'&&i.name==col[k].name+' Annual')));if(!hit)log.push(`${id}: step ${s} has no issue`);else seq.push(hit)}}}
 const have=new Set(seq.map(key)),lead=[],tail=[];let seen=false;for(const i of list){if(have.has(key(i)))seen=true;else(seen?tail:lead).push(i)}
 if(lead.length||tail.length)log.push(`${id}: outside the steps ${[...lead,...tail].map(key)}`);const inn=new Set(list.map(key));const extra=seq.filter(i=>!inn.has(key(i)));if(extra.length)log.push(`${id}: from other stories ${extra.map(key).join(' ')}`);
 return [...lead,...seq,...tail]};
// The year a series began, by when its first issue went on sale (covers are dated about two months later). Checked against the Marvel and DC wikis. Shown until the series itself is looked up. By name, with the first year of the stories it holds for when there are several.
const START=Object.fromEntries(`Gotham Central 2003|New X-Men 2001|New X-Men Annual 2001|Ultimate War 2002|Ultimate Six 2003|Born 2003|Giant-Size Astonishing X-Men 2008|Ultimates Annual 2005|Friendly Neighborhood Spider-Man 2005|Marvel Knights Spider-Man 2004|Ultimate Spider-Man Annual 2005|Annihilation: Prologue 2006|Annihilation: Nova 2006|Annihilation 2006|Nova Annual 2008|Annihilation: Conquest Prologue 2007|Annihilation: Conquest – Starlord 2007|Annihilation: Conquest 2007|X-Men: Messiah Complex 2007|Uncanny X-Men 1981|X-Factor 2005|X-Men 1991|X-Men: Legacy 2008|Ultimatum: Spider-Man Requiem 2009|Wolverine 2003|Wolverine Giant-Size Old Man Logan 2009|New Avengers 2004,2012:2013|New Avengers Finale 2010|Siege: Secret Warriors 2010|Secret Warriors 2009|FF 2011|Fantastic Four 1998|Journey into Mystery 2011|The Mighty Thor 2011,2015:2015|Ultimate Fallout 2011|Ultimate Comics Spider-Man 2011|Spider-Men 2012|Avengers 1998,2012:2012|Superior Spider-Man 2013|Thor: God of Thunder 2012|Ultimate Spider-Man 2000|Miles Morales: Ultimate Spider-Man 2014|Edge of Spider-Verse 2014|Avengers World 2014|Absolute Carnage 2019|Absolute Carnage: Miles Morales 2019|War of the Realms 2019|King Thor 2019|Inferno 2021|King in Black 2020|Cataclysm: The Ultimates’ Last Stand 2013|Cataclysm: Ultimate Spider-Man 2013|Cataclysm: Survive 2014|Miles Morales: Spider-Man Annual 2021|Ultimate Endgame 2025|Devil’s Reign 2021|Devil’s Reign: Omega 2022|Amazing Spider-Man 1999,2018:2018
Catwoman: Selina’s Big Score 2002|Detective Comics 1937|Catwoman 2001,2018:2018|Catwoman Secret Files 2002|Batman 1940,2011:2011,2016:2016|Batman Annual 1961,2011:2012,2016:2016|Wonder Woman: The Hiketeia 2002|Wonder Woman 1987,2011:2011,2016:2016|Superman/Batman 2003|Superman/Batman Secret Files & Origins 2003 2003|Superman/Batman Annual 2006|DC: The New Frontier 2004|Justice League: The New Frontier Special 2008|The Flash 1987,2016:2016|Nightwing 1996,2016:2016|Superman 1987,2006:1939,2016:2016|Action Comics 1938|Adventures of Superman 1987|JLA 1997|Countdown to Infinite Crisis 2005|The OMAC Project 2005|Villains United 2005|Day of Vengeance 2005|Rann-Thanagar War 2005|Infinite Crisis 2005|Infinite Crisis Secret Files 2006 2006|Day of Vengeance: Infinite Crisis Special 2006|Rann-Thanagar War: Infinite Crisis Special 2006|The OMAC Project: Infinite Crisis Special 2006|Villains United: Infinite Crisis Special 2006|Birds of Prey 1999|Justice Society of America 2006,2022:2022|Sinestro Corps Special 2007|DC Universe 2008|Final Crisis 2008|Final Crisis: Superman Beyond 2008|Final Crisis: Submit 2008|Final Crisis: Rage of the Red Lanterns 2008|Blackest Night 2009|Suicide Squad 1987|Doom Patrol 2009|Batman: The Return 2010|Batman Incorporated 2010|Batman Incorporated: Leviathan Strikes 2011|The Flash Annual 2012,2018:2018|Animal Man 2011|Animal Man Annual 2012|Swamp Thing 2011|Swamp Thing Annual 2012|Batman and Robin Annual 2013|Green Arrow 2011|Justice League of America 2013|Justice League Dark 2011|Secret Origins 2014|Green Arrow: Futures End 2014|Grayson: Futures End 2014|Robin Rises: Omega 2014|Robin Rises: Alpha 2014|Grayson 2014|Grayson Annual 2014|The Multiversity 2014|The Multiversity: The Society of Super-Heroes 2014|The Multiversity: The Just 2014|The Multiversity: Pax Americana 2014|The Multiversity: Thunderworld Adventures 2014|The Multiversity: Guidebook 2015|The Multiversity: Mastermen 2015|The Multiversity: Ultra Comics 2015|Darkseid War Special 2016|Robin War 2015|Batman: Rebirth 2016|Superman: Rebirth 2016|Superman Annual 2016|The Flash: Rebirth 2009,2016:2016|Wonder Woman: Rebirth 2016|Dark Days: The Forge 2017|Dark Days: The Casting 2017|Dark Nights: Metal 2017|Justice League: No Justice 2018|Justice League 2011,2018:2018|Justice League Annual 2019|Batman: Curse of the White Knight 2019|Batman: White Knight Presents: Von Freeze 2019|Infinite Frontier 2021|Justice League Incarnate 2021|Superman and the Authority 2021|Warworld Apocalypse 2022|The Human Target 2021|Tales of the Human Target 2022|The New Golden Age 2022|Batman: One Bad Day: The Riddler 2022|Batman: One Bad Day: Two-Face 2022|Batman: One Bad Day: The Penguin 2022|Batman: One Bad Day: Mr. Freeze 2022|Batman: One Bad Day: Catwoman 2023|Batman: One Bad Day: Bane 2023|Batman: One Bad Day: Clayface 2023|Batman: One Bad Day: Ra’s al Ghul 2023|Lex Luthor Special 2025|Ark M Special 2026|Supergirl 2025|Superman Unlimited 2025|Absolute Batman 2024`.split(/[|\n]/).map(x=>{const m=/^(.*?) (\d{4}(?:,\d{4}:\d{4})*)$/.exec(x);return [m[1],m[2].split(',').map(y=>y.includes(':')?y.split(':').map(Number):[0,+y])]}));
// Who wrote each series of a story. The artifact credits a story as a whole, artists included, so its writers are picked out by name.
const WRITERS=new Set('Geoff Johns|Mark Millar|Brian Reed|Matt Fraction|Marc Guggenheim|Joe Kelly|Mark Waid|Fred Van Lente|Zeb Wells|Andy Lanning|Brian Michael Bendis|Ed Brubaker|Jonathan Hickman|Chris Condon|Alex Paknadel|Bryan Hill|Peach Momoko|Scott Beatty|Alex Ross|Keith Champagne|Grant Morrison|Greg Rucka|Jeff Katz|Mike Johnson|John Ostrander|Peter Tomasi|Brian Buccellato|James Tynion IV|Jeremy Adams|Tim Sheridan|Tim Seeley|Joshua Williamson|Jeff Lemire|Scott Snyder|Frank Tieri|Christopher Yost'.split('|'));
// Stories whose series have different writers. Null where it isn't sure.
const WROTE={'marvel-prucka':{'The Punisher':'Greg Rucka','Avenging Spider-Man':'Mark Waid'},'marvel-anxm':{'All-New X-Men':'Brian Michael Bendis'},'marvel-sos':{'Sins of Sinister':'Kieron Gillen','Storm & the Brotherhood of Mutants':'Al Ewing','Nightcrawlers':'Si Spurrier','Immoral X-Men':'Kieron Gillen','Sins of Sinister: Dominion':'Kieron Gillen'},'marvel-miles1':{'Ultimate Fallout':'Brian Michael Bendis and others'},'marvel-ults':{'Ultimate Comics: The Ultimates':'Jonathan Hickman, Sam Humphries'},'marvel-ddcold':{'Daredevil: Cold Day in Hell':'Charles Soule, Steve McNiven'},
'dc-glrc':{'Green Lantern Corps: Recharge':'Geoff Johns, Dave Gibbons'},'dc-glc2':{'Green Lantern Corps':'Peter Tomasi, Sterling Gates'},'dc-sbc':{'Superman/Batman':'Scott Kolins, Matt Cherniss, Peter Johnson'},'dc-sb6':{'Superman/Batman':'Joe Casey, Joshua Williamson'},'dc-sb7':{'Superman/Batman':'Judd Winick, Joshua Williamson'},'dc-sbk':{'Superman/Batman':'Cullen Bunn, Chris Roberson, Joe Kelly'},
'dc-ss1':{'Batman Annual':'Scott Snyder, James Tynion IV'},'dc-ss2b':{'Batman':'Scott Snyder, James Tynion IV'},'dc-inc3':{'Batman Incorporated':'Grant Morrison, Chris Burnham','Batman Incorporated Special':'Chris Burnham and others'},'dc-gr2':{'Grayson':'Tim Seeley, Tom King and others','Grayson Annual':'Tim Seeley, Tom King and others','Robin War':'Tom King'},
'dc-tk':{'Batman: Rebirth':'Scott Snyder, Tom King'},'dc-spr':{'Superman: Rebirth':'Peter Tomasi, Patrick Gleason','Superman':'Peter Tomasi, Patrick Gleason','Superman Annual':'Peter Tomasi, Patrick Gleason'},'dc-sprc':{'Superman':'Peter Tomasi, Patrick Gleason'},'dc-met':{'Dark Days: The Forge':'Scott Snyder, James Tynion IV','Dark Days: The Casting':'Scott Snyder, James Tynion IV'},
'marvel-uxm2':{'Ultimate X-Men':'Mark Millar, Chuck Austen'},'marvel-jms3b':{'Amazing Spider-Man':'J. Michael Straczynski, Peter David, Reginald Hudlin','Friendly Neighborhood Spider-Man':'Peter David, Reginald Hudlin, J. Michael Straczynski','Marvel Knights Spider-Man':'Peter David, Reginald Hudlin, J. Michael Straczynski'},'marvel-annih':{'Annihilation: Prologue':'Keith Giffen','Annihilation: Nova':'Dan Abnett, Andy Lanning','Annihilation':'Keith Giffen'},
'marvel-conq':{'Annihilation: Conquest Prologue':'Dan Abnett, Andy Lanning','Annihilation: Conquest – Starlord':'Keith Giffen','Nova':'Dan Abnett, Andy Lanning','Annihilation: Conquest':'Dan Abnett, Andy Lanning'},'marvel-messc':{'X-Men: Messiah Complex':'Ed Brubaker','Uncanny X-Men':'Ed Brubaker','X-Factor':'Peter David','New X-Men':'Craig Kyle, Christopher Yost','X-Men':'Mike Carey'},
'marvel-sw':{'Siege: Secret Warriors':'Jonathan Hickman'},'marvel-messw':{'X-Force/Cable: Messiah War':'Craig Kyle, Christopher Yost','Cable':'Duane Swierczynski','X-Force':'Craig Kyle, Christopher Yost'},'marvel-secc':{'X-Men: Second Coming':'Craig Kyle, Christopher Yost and others','Uncanny X-Men':'Matt Fraction','New Mutants':'Zeb Wells','X-Men: Legacy':'Mike Carey','X-Force':'Craig Kyle, Christopher Yost'},
'marvel-loki':{'The Mighty Thor':'Matt Fraction'},'marvel-sv':{'Edge of Spider-Verse':null},'marvel-one99':{'Conan 2099':'Gerry Duggan','Venom 2099':'Jody Houser','Ghost Rider 2099':'Ed Brisson','Punisher 2099':'Lonnie Nadler, Zac Thompson','Fantastic Four 2099':'Karla Pacheco'},'marvel-inc':{'Free Comic Book Day 2025':null,'Ultimate Spider-Man: Incursion':'Deniz Camp, Cody Ziglar'},
'marvel-krak':{'Fall of the House of X':'Gerry Duggan','Rise of the Powers of X':'Kieron Gillen','X-Men: Forever':'Kieron Gillen','X-Men':'Gerry Duggan and others'},
'dc-cw1':{'Catwoman: Selina’s Big Score':'Darwyn Cooke'},'dc-wwr2':{'The Flash':'Geoff Johns'},'dc-ic':{'Countdown to Infinite Crisis':'Geoff Johns, Greg Rucka, Judd Winick','The OMAC Project':'Greg Rucka','Superman':'Mark Verheiden, Judd Winick','Action Comics':'Gail Simone, Judd Winick','Adventures of Superman':'Greg Rucka, Judd Winick','Infinite Crisis':'Geoff Johns','Wonder Woman':'Greg Rucka','Villains United':'Gail Simone','Day of Vengeance':'Bill Willingham','Rann-Thanagar War':'Dave Gibbons','JLA':'Geoff Johns, Allan Heinberg','Infinite Crisis Secret Files 2006':'Marv Wolfman','Day of Vengeance: Infinite Crisis Special':'Bill Willingham','Rann-Thanagar War: Infinite Crisis Special':'Dave Gibbons','The OMAC Project: Infinite Crisis Special':'Greg Rucka','Villains United: Infinite Crisis Special':'Gail Simone'},
'dc-sb3':{'Superman/Batman Annual':'Joe Kelly'},'dc-sbt':{'Superman/Batman Annual':'Joe Kelly'},'dc-sb5':{'Superman/Batman Annual':'Len Wein'},'dc-sbx':{'Superman/Batman Annual':'James Robinson'},'dc-gl1':{'Green Lantern Corps':'Dave Gibbons, Peter Tomasi'},'dc-gl2':{'Green Lantern Corps':'Peter Tomasi'},'dc-gl3':{'Green Lantern':'Geoff Johns','Green Lantern Corps':'Tony Bedard','Green Lantern: Emerald Warriors':'Peter Tomasi'},'dc-rip':{'DC Universe':'Geoff Johns, Grant Morrison'},'dc-sx3':{'Suicide Squad':'Gail Simone, John Ostrander','Secret Six':'Gail Simone, John Ostrander','Action Comics':'Paul Cornell','Doom Patrol':'Keith Giffen'},
'dc-rot':{'Animal Man':'Jeff Lemire','Swamp Thing':'Scott Snyder','Swamp Thing Annual':'Scott Snyder, Scott Tuft'},'dc-tw':{'Justice League':'Geoff Johns','Justice League of America':'Geoff Johns, Jeff Lemire','Justice League Dark':'Jeff Lemire'},'dc-sprb':{'Superman':'Peter Tomasi, Patrick Gleason','Action Comics':'Dan Jurgens'},'dc-but':{'Batman':'Tom King','The Flash':'Joshua Williamson'},'dc-jls':{'Justice League: No Justice':'Scott Snyder, James Tynion IV, Joshua Williamson'},'dc-if':{'Justice League Incarnate':'Joshua Williamson, Dennis Culver'},
'dc-wws':{'Action Comics':'Phillip Kennedy Johnson','Action Comics 2021 Annual':'Phillip Kennedy Johnson','Action Comics 2022 Annual':'Phillip Kennedy Johnson','Superman and the Authority':'Grant Morrison','Warworld Apocalypse':'Phillip Kennedy Johnson'},'dc-obd':{'Batman: One Bad Day: The Riddler':'Tom King','Batman: One Bad Day: Two-Face':'Mariko Tamaki','Batman: One Bad Day: The Penguin':'John Ridley','Batman: One Bad Day: Mr. Freeze':'Gerry Duggan','Batman: One Bad Day: Catwoman':'G. Willow Wilson','Batman: One Bad Day: Bane':'Joshua Williamson','Batman: One Bad Day: Clayface':'Collin Kelly, Jackson Lanzing','Batman: One Bad Day: Ra’s al Ghul':'Tom Taylor'},
'dc-bz3':{'Batman/Catwoman: The Gotham War – Battle Lines':'Chip Zdarsky, Tini Howard','Batman':'Chip Zdarsky','Catwoman':'Tini Howard','The Gotham War – Red Hood':'Matthew Rosenberg','The Gotham War – Scorched Earth':'Chip Zdarsky, Tini Howard'},'dc-su4':{'Lex Luthor Special':'Joshua Williamson'},'dc-ab3':{'Absolute Batman 2025 Annual':'Daniel Warren Johnson','Ark M Special':'Scott Snyder, Frank Tieri'},'dc-su7':{'Action Comics':'Mark Waid','Supergirl':'Sophie Campbell','Superman Unlimited':'Dan Slott','Superman':'Joshua Williamson','Kingdom of Zod Special':'Joshua Williamson, Sophie Campbell, Mark Waid'}};
const writers=(e,name)=>{const w=WROTE[e.of??e.id]?.[name];if(w!==undefined)return w;const all=e.by.replace(/ and others$/,'').split(', ').filter((n,i)=>!i||WRITERS.has(n));return all.length>4?all[0]+' and others':all.join(', ')};
// The last chapters, by when each story's first issue went on sale. Marvel's two lines are one chronology here, where the artifact gives each a chapter.
// `from` is the first chapter of the artifact that is replaced: every story from there on has to be listed.
const CHAPTERS={marvel:{from:9,list:[
 ['Fresh Start','2018–22. New starts for Venom, the Hulk, Thor and Daredevil, and a new era for the X-Men.','m','venom ihulk thor18 ahm1 dd smls ssb hox e99 doom99 one99 hickx gotg venom2 bwid im20'],
 ['Devil’s Reign and Judgment Day','2021–23. Eternals leads into Judgment Day, and Daredevil’s story ends here.','m','etern ahm2 mk21 ddend immx xred exo99 axe ff22 witch dg99'],
 ['Ultimate Invasion and the Fall of X','2023–24. A second Ultimate line begins in 6160, beside the main universe. They stay apart, so each can also be read on its own.','mn','inv ithor gods uu1 krak us1 moh99 bx1 ux1 sym99 ul1 ann99 us2 bx2 ux2 con99 oyi'],
 ['One World Under Doom','2024–25. Doom rules 616, while the stories of 6160 build towards their ending.','mn','ul2 w1 us3 owud bx3 ff22b ux3 ddcold inc imper ul3 cap25 us4 dmd99 two end99'],
 ['Endgame, Armageddon and Midnight','2025–26. The 6160 line ends, Armageddon draws on both universes, and Midnight opens a world of horror that needs no earlier reading.','mnk','w2 end rage99 fin imp arm kx kf ks av26']]},
dc:{from:9,list:[
 ['DC All In','2024–25. Two lines run side by side from here. The Absolute books need no homework.','pa','ALLIN bz6 ab1 byo aw1 su4 as1 jlu bdp af1 h2 mm ag1 ab2 fcbd as2 aw2 su5 ksp'],
 ['DC K.O.','2025–26. An event in the main line. The two lines stay independent.','pa','bf af2 ae ag2 ko jlub ab3 aw3 as3 mm2'],
 ['DC Next Level','2026. New series in the main line after DC K.O., while the Absolute line goes on.','pa','lobo bwom dstr afg su6 fire agg ab4 zata aga aca aws4 su7 asn byd teent cass btw su8 bark'],
 ['Absolute Justice','2027. The heroes of the Absolute line in one event.','pa','ab5 abc aj']]}};
// Stories the artifact doesn't have, each placed after another one, or in a chapter of its own at the start.
const {SPLIT,NAME}=require('./stories.cjs');const {DATES,END}=require('./dates.cjs');
const {MORE,WINDOW,AFTER}=require('./more.cjs');
const {RATED}=require('./rated.cjs');
const EXTRA={marvel:{list:[
 ['pmax',{id:'supp',lane:'o',title:'Supreme Power, Contact / Powers and Principalities',years:[2003,2004],by:'J. Michael Straczynski, Gary Frank',about:'A child falls from the sky, and the government raises him.',how:'Easy to start here. A realistic, adult take on the Justice League idea, in a world of its own. By the writer of Amazing Spider-Man.',parts:[['Supreme Power',2003]],runs:[[0,'1 2 3 4 5 6 7 8 9 10 11 12']]}],
 ['ddb3',{id:'supp2',lane:'o',title:'Supreme Power, High Command',years:[2004,2005],by:'J. Michael Straczynski, Gary Frank',about:'Hyperion learns what his life has been built on.',how:'Read Contact / Powers and Principalities first. It goes on in Squadron Supreme (2006), which stopped at #7 without an ending.',parts:[['Supreme Power',2003]],runs:[[0,'13 14 15 16 17 18']]}],
 ['avx',{id:'furym',lane:'o',title:'Fury, My War Gone By',years:[2012,2013],by:'Garth Ennis, Goran Parlov',about:'An old Nick Fury looks back on fifty years of secret wars, from Indochina to Nicaragua.',how:'Stands alone. A war and spy story without powers, for adult readers. By the writer of Punisher MAX, and set in the same world.',parts:[['Fury Max',2012]],runs:[[0,'1 2 3 4 5 6 7 8 9 10 11 12 13']]}],
 ['jms',{id:'wbf',lane:'m',title:'Punisher, Welcome Back, Frank',years:[2000,2001],by:'Garth Ennis, Steve Dillon',about:'Frank Castle comes home to New York and takes on a crime family, one member at a time.',how:'Easy to start here, no other reading needed. A very violent black comedy, for adult readers. Punisher MAX is by the same writer, but it is a separate and much darker story.',parts:[['The Punisher',2000]],runs:[[0,'1 2 3 4 5 6 7 8 9 10 11 12']]}],
 ['cwar',{id:'pwj',lane:'m',title:'Punisher War Journal, How I Won the War / Goin’ Out West',years:[2006,2007],by:'Matt Fraction, Ariel Olivetti',about:'Frank Castle picks a side in Civil War, then goes after a man who dresses like Captain America.',how:'#1–3 run alongside Civil War.',parts:[['Punisher War Journal',2006]],runs:[[0,'1 2 3 4 5 6 7 8 9 10 11']]}],
 ['wwh',{id:'pwj2',lane:'m',title:'Punisher War Journal, Hunter/Hunted / Jigsaw',years:[2007,2009],by:'Matt Fraction, Rick Remender, Cory Walker, Howard Chaykin',about:'Kraven’s son hunts Frank, and an old enemy puts together a plan to break him.',how:'Read Goin’ Out West first. #12 ties into World War Hulk, and #24–25 into Secret Invasion.',parts:[['Punisher War Journal',2006]],runs:[[0,'12 13 14 15 16 17 18 19 20 21 22 23 24 25 26']]}],
 ['ddwaid',{id:'prucka',lane:'m',title:'Punisher',years:[2011,2012],by:'Greg Rucka, Marco Checchetto',about:'A wedding ends in a massacre, and the bride and Frank Castle want the same people.',how:'Easy to start here. Serious and grounded. Avenging Spider-Man #6, Punisher #10 and Daredevil (2011) #11 are the three parts of The Omega Effect. The story ends in Punisher: War Zone.',parts:[['The Punisher',2011],['Avenging Spider-Man',2011]],runs:[[0,'1 2 3 4 5 6 7 8 9'],[1,'6'],[0,'10 11 12 13 14 15 16']]}],
 ['hawk',{id:'pzone',lane:'m',title:'Punisher: War Zone',years:[2012,2013],by:'Greg Rucka, Carmine Di Giandomenico',about:'The Avengers decide that somebody has to stop the Punisher.',how:'The ending of the 2011 series, so read that first.',parts:[['Punisher: War Zone',2012]],runs:[[0,'1 2 3 4 5']]}],
 ['jms',{id:'uxm1b',lane:'u',title:'Ultimate X-Men, Return to Weapon X',years:[2001,2002],by:'Mark Millar, Adam Kubert, Tom Raney and others',about:'The people who made Wolverine a weapon want him back, and the other mutants with him.',how:'Read The Tomorrow People first.',parts:[['Ultimate X-Men',2001]],runs:[[0,'7 8 9 10 11 12']]}],
 ['blue',{id:'uxm2b',lane:'u',title:'Ultimate X-Men, Hellfire and Brimstone',years:[2002,2002],by:'Mark Millar, Adam Kubert, Kaare Andrews',about:'A rich and secretive club offers the X-Men its help.',how:'Read World Tour first.',parts:[['Ultimate X-Men',2001]],runs:[[0,'21 22 23 24 25']]}],
 ['jms2b',{id:'uwar',lane:'u',title:'Ultimate War',years:[2002,2003],by:'Mark Millar, Chris Bachalo',about:'The Ultimates are sent after the X-Men, who have become the most wanted team in the world.',how:'Read Hellfire and Brimstone and The Ultimates first. Leads straight into Return of the King.',parts:[['Ultimate War',null]],runs:[[0,'1 2 3 4']]}],
 ['uwar',{id:'uxm2c',lane:'u',title:'Ultimate X-Men, Return of the King',years:[2003,2003],by:'Mark Millar, Adam Kubert, David Finch',about:'The X-Men are on the run, and Magneto is ready for war.',how:'Read Ultimate War first. The end of Millar’s run.',parts:[['Ultimate X-Men',2001]],runs:[[0,'26 27 28 29 30 31 32 33']]}],
 ['uxm2',{id:'newx2',lane:'m',title:'New X-Men, New Worlds / Riot at Xavier’s',years:[2002,2003],by:'Grant Morrison, Igor Kordey, John Paul Leon, Frank Quitely and others',about:'The X-Men go public around the world, while trouble grows inside their own school.',how:'Read E Is for Extinction / Imperial first. Riot at Xavier’s is #134–138.',parts:[['New X-Men',null]],runs:[[0,'127 128 129 130 131 132 133 134 135 136 137 138']]}],
 ['runa',{id:'newx3',lane:'m',title:'New X-Men, Assault on Weapon Plus / Planet X / Here Comes Tomorrow',years:[2003,2004],by:'Grant Morrison, Chris Bachalo, Phil Jimenez, Marc Silvestri',about:'Secrets come out one after the other, and the X-Men’s worst enemy makes his move.',how:'The ending of the run, so read the two parts before it first. #139–141 are a murder mystery, Assault on Weapon Plus is #142–145, Planet X is #146–150 and Here Comes Tomorrow is #151–154. Leads into Astonishing X-Men.',parts:[['New X-Men',null]],runs:[[0,'139 140 141 142 143 144 145 146 147 148 149 150 151 152 153 154']]}],
 ['thor',{id:'anxm',lane:'m',title:'All-New X-Men',years:[2012,2013],by:'Brian Michael Bendis, Stuart Immonen, David Marquez',about:'The five original X-Men, still teenagers, are brought to the present and see what became of them.',how:'An easy way into the X-Men. Read Avengers vs. X-Men first, or a recap. Read it side by side with Uncanny X-Men, by the same writer. #16 opens Battle of the Atom.',parts:[['All-New X-Men',null]],runs:[[0,'1 2 3 4 5 6 7 8 9 10 11 12 13 14 15']]}],
 ['witch',{id:'sos',lane:'m',title:'Sins of Sinister',years:[2023,2023],by:'Kieron Gillen, Al Ewing, Si Spurrier',about:'Mister Sinister gets his way, and the future goes wrong for a thousand years.',how:'Read Immortal X-Men #1–10 first, then come back to it at #11. The series take turns, so follow the order of the issues.',parts:[['Sins of Sinister',null],['Storm & the Brotherhood of Mutants',null],['Nightcrawlers',null],['Immoral X-Men',null],['Sins of Sinister: Dominion',null]],runs:[[0,'1'],[1,'1'],[2,'1'],[3,'1'],[2,'2'],[3,'2'],[1,'2'],[3,'3'],[1,'3'],[2,'3'],[4,'1']]}],
 ['sym99',{id:'ava',lane:'o',title:'Aliens vs. Avengers',years:[2024,2025],by:'Jonathan Hickman, Esad Ribić',about:'Xenomorphs reach an Earth many years in the future, and the Avengers left to face them have grown old.',how:'Stands alone. Horror, by the writer and artist of Secret Wars.',parts:[['Aliens vs. Avengers',null]],runs:[[0,'1 2 3 4']]}]]},
dc:{first:{title:'Origins and Legends',lead:'1987–2000. Stories that later writers keep coming back to.',lanes:['n'],list:[
 {id:'by1',lane:'n',title:'Batman, Year One',years:[1987,1987],by:'Frank Miller, David Mazzucchelli',about:'Bruce Wayne and Jim Gordon each spend a first year in a corrupt Gotham.',how:'Easy to start here. Sober 1980s art. The Man Who Laughs (2005) picks up where it ends.',parts:[['Batman',null]],runs:[[0,'404 405 406 407']]},
 {id:'tkj',lane:'n',title:'Batman: The Killing Joke',years:[1988,1988],by:'Alan Moore, Brian Bolland',about:'The Joker tries to prove that one bad day can break anyone.',how:'A one-shot. Set later in Batman’s career than the other stories here. Read it before Three Jokers. Content warning: graphic violence, including against a woman.',parts:[['Batman: The Killing Joke',null]],runs:[[0,'1']]},
 {id:'tlh',lane:'n',title:'Batman: The Long Halloween',years:[1996,1997],by:'Jeph Loeb, Tim Sale',about:'A killer strikes on every holiday, while Gotham’s crime families are at war.',how:'Best after Year One, but it also works on its own. Stylised art, full of shadows.',parts:[['Batman: The Long Halloween',null]],runs:[[0,'1 2 3 4 5 6 7 8 9 10 11 12 13']]},
 {id:'sfas',lane:'n',title:'Superman for All Seasons',years:[1998,1998],by:'Jeph Loeb, Tim Sale',about:'Clark Kent’s first year as Superman, one season per issue, each told by someone who knows him.',how:'Stands alone. Warm, rounded art by the artist of The Long Halloween.',parts:[['Superman for All Seasons',null]],runs:[[0,'1 2 3 4']]},
 {id:'dv',lane:'n',title:'Batman: Dark Victory',years:[1999,2000],by:'Jeph Loeb, Tim Sale',about:'A new killer is at work in Gotham after the Holiday murders.',how:'The sequel to The Long Halloween, so read that first.',parts:[['Batman: Dark Victory',null]],runs:[[0,'0 1 2 3 4 5 6 7 8 9 10 11 12 13']]}]},
 list:[
 ['ryo',{id:'ego',lane:'n',title:'Batman: Ego',years:[2000,2000],by:'Darwyn Cooke',about:'After a case goes wrong, Bruce Wayne has it out with the Batman in his head.',how:'A one-shot that stands alone. Retro, cartoon-like art.',parts:[['Batman: Ego',null]],runs:[[0,'1']]}],
 ['nyo',{id:'tmwl',lane:'n',title:'Batman: The Man Who Laughs',years:[2005,2005],by:'Ed Brubaker, Doug Mahnke',about:'Batman and Gordon face the Joker for the first time.',how:'A one-shot. It picks up where Batman, Year One ends, so read that first.',parts:[['Batman: The Man Who Laughs',null]],runs:[[0,'1']]}],
 ['clc',{id:'bimp',lane:'o',title:'Batman: The Imposter',years:[2021,2021],by:'Mattson Tomlin, Andrea Sorrentino',about:'Someone dressed as Batman is killing criminals, and the real one has to clear his name.',how:'Stands alone. A realistic take, for adult readers.',parts:[['Batman: The Imposter',null]],runs:[[0,'1 2 3']]}],
 ['rab',{id:'odk',lane:'o',title:'Batman: One Dark Knight',years:[2021,2022],by:'Jock',about:'Batman has to get a dangerous prisoner across Gotham on foot, during a blackout.',how:'Stands alone. More action than story, by the artist of The Black Mirror.',parts:[['Batman: One Dark Knight',null]],runs:[[0,'1 2 3']]}],
 ['su1',{id:'slost',lane:'p',title:'Superman: Lost',years:[2023,2024],by:'Christopher Priest, Carlo Pagulayan',about:'Superman comes home minutes after he left, but for him twenty years have passed.',how:'Stands alone.',parts:[['Superman: Lost',null]],runs:[[0,'1 2 3 4 5 6 7 8 9 10']]}],
 ['wk',{id:'cotn',lane:'o',title:'Batman: Creature of the Night',years:[2017,2019],by:'Kurt Busiek, John Paul Leon',about:'In 1968 Boston, a boy who loves Batman comics loses his parents, and a familiar figure appears.',how:'Stands alone, but goes best after Superman: Secret Identity, by the same writer.',parts:[['Batman: Creature of the Night',null]],runs:[[0,'1 2 3 4']]}],
 ['bz3',{id:'com',lane:'o',title:'Batman: City of Madness',years:[2023,2024],by:'Christian Ward',about:'Something gets out of the other Gotham, buried far below the city.',how:'Read Court of Owls first. Cosmic horror, for adult readers.',parts:[['Batman: City of Madness',null]],runs:[[0,'1 2 3']]}]]}};
// Sections are named after a saga, an arc or an era, never a date.
const SECTION={'A new century':'Nu Marvel','A bigger multiverse':'Infinite Frontier and Dawn of DC','The road to Flashpoint':'Blackest Night and Brightest Day','Rebirth and Doomsday':'DC Rebirth'};
// The timeline has no "today": what was said about the present is said about the story instead.
const TIMELESS={'marvel-uxm1':{title:'Ultimate X-Men, The Tomorrow People',plain:false,years:[2001,2002],by:'Mark Millar, Geoff Johns, Adam Kubert, Andy Kubert',how:'#1–6 are a complete first story. #½ is a separate short story by Geoff Johns.',runs:[[0,'1 2 3 4 5 6 ½']]},
'marvel-uxm2':{title:'Ultimate X-Men, World Tour',plain:false,years:[2002,2002],by:'Mark Millar, Chuck Austen, Adam Kubert, Chris Bachalo, Esad Ribić',about:'A trip around the world brings the X-Men face to face with Professor X’s past.',how:'Read Return to Weapon X first. #13–14 are a separate story about Gambit, by another team.',parts:[['Ultimate X-Men',2001]],runs:[[0,'13 14 15 16 17 18 19 20']]},
'marvel-newx':{title:'New X-Men, E Is for Extinction / Imperial',plain:false,years:[2001,2002],by:'Grant Morrison, Frank Quitely, Ethan Van Sciver, Igor Kordey and others',how:'Easy to start here. The Annual goes after #116. The art changes often: Quitely’s issues are superb, others are rougher.',runs:[[0,'114 115 116'],[1,'2001'],[0,'117 118 119 120 121 122 123 124 125 126']]},'dc-tj':{how:'Read The Killing Joke and Under the Red Hood first. Sits a little outside the main continuity.'},'marvel-smls':{about:'Peter Parker ages in real time from the 1960s on.'},'marvel-inv':{how:'Start of the second Ultimate line. It opens in 616.'},'marvel-inc':{about:'Miles Morales visits the Ultimate universe of 6160.'},'marvel-fin':{about:'A farewell to the Ultimate universe of 6160.'},
'marvel-dmd99':{about:'The Doom of 2099 travels back to face the Doom of the present.'},'marvel-cap25':{about:'Chip Zdarsky’s Captain America.',runs:[[0,'1 2 3 4 5 6 7 8 9 10 11 12 13 14 15 16 17 18']]},'marvel-av26':{about:'Chip Zdarsky’s Avengers.'},'marvel-dd':{how:'Easy to start here. The story ends in Devil’s Reign. Drawn by the artist of the 2024 Ultimate Spider-Man.'},
'marvel-immx':{how:'Read Hickman’s X-Men first, up to Inferno. #5–7 run alongside A.X.E.: Judgment Day. Pause after #10 for Sins of Sinister. The story ends in Fall of the House of X.'},
'dc-wyo':{about:'Two stories told in turns: Diana’s present, and her origin.',how:'Read the issues in number order. The Lies is the present. Year One, in the even issues from #2 to #14, is the origin.'},
'dc-h2':{how:'The sequel to Hush, so read that first. This is the first half, and it stops on a cliffhanger.'},'dc-bf':{how:'Easy to start here.'},'dc-fire':{how:'Easy to start here, no other reading needed. 15 issues.'},'dc-aga':{how:'12 issues. Read the Absolute Black Canary one-shot between #6 and #7.'},'dc-aca':{how:'Read some Absolute Batman first. 12 issues.'},
'dc-su8':{title:'Superman',about:'Superman after Kingdom of Zod.'},'dc-ab5':{title:'Absolute Batman'},
// The Secret Files issue reads before #1.
'dc-pe':{runs:[[1,'1'],[0,'1 2 3 4 5 6 7']]}};
// Notes that pointed at a neighbour, a volume or a part number, which are not the same here.
const NOTE={'marvel-e99':['The one-shots just below fit','The 2099 one-shots of 2019 fit'],'marvel-gwen':['the Spider-Verse entry just above','the Spider-Verse story'],'marvel-miles3':['the event just above','Cataclysm'],'dc-bnrb':['the Batman story just above','Batman, Death of the Family'],
'marvel-ddb3':['Read Vols. 1 and 2 first.','Read The Widow first.'],'marvel-jms2c':['Read Vols. 1 and 2 first.','Read the stories before it first.'],'marvel-jms4':['Fine to read without Vols. 3 and 4.','It can be read without The Other.'],
'marvel-s99b':['Spider-Man 2099 (Part 1)','Out of Time / Spider-Verse'],'marvel-sw99':['Best read between Parts 1 and 2 of that series.','Best read after Spider-Man 2099, Out of Time / Spider-Verse.'],'marvel-ewu2':['Read Part 1 first.','Read Start with the Impossible first.'],
'marvel-owud':['Fantastic Four (Part 1). Read Part 2 alongside.','the Fantastic Four stories from 2022. Read Our World Under Doom alongside.']};
// Reading is up to the reader, so no note calls a story optional or says to skip it: it says how the story connects.
const REWORD={
'marvel-ewu1':[['Civil War II, which you can skip.','Civil War II.']],
'marvel-uff':[['Read #1–6, and more if you like it.','Only #1–6 are in this timeline.']],
'marvel-hom':[['Skip the tie-ins.','The main series is complete without the tie-ins.']],
'marvel-annih':[['lead-ins (#1–4 each) are optional.','series (#1–4 each) are also lead-ins.']],
'marvel-dcap':[['are an optional bridge between','are the bridge between']],
'marvel-conq':[['skip the Nova column if you aren’t reading that series.','the Nova column holds that series’ tie-ins.'],['The Quasar and Wraith lead-ins are optional.','Quasar and Wraith are also lead-ins.']],
'marvel-bnd':[['Long, uneven and optional. To sample it, try New Ways to Die (#568–573) or The Gauntlet and Grim Hunt (#612–637).','Long and uneven, with New Ways to Die (#568–573) and The Gauntlet and Grim Hunt (#612–637) among its better stretches.']],
'marvel-wok':[['Read Guardians of the Galaxy (2008) #1–12 first, and Nova #1–23 if you’re reading it.','Read Guardians of the Galaxy (2008) #1–12 and Nova #1–23 first.'],['a good optional lead-in.','a good lead-in.']],
'marvel-messw':[['and the weakest, so you can skip it.','and the weakest.']],
'marvel-reborn':[['are an optional bridge between','are the bridge between']],
'marvel-timp':[['The epilogue, Devastation, is optional.','Devastation is the epilogue.']],
'marvel-ults2':[['Skippable: it’s what follows','It’s what follows']],
'marvel-axis':[['Easy to skip. It only helps to explain','It helps to explain']],
'marvel-ph15':[['Stands alone. Fun, not essential.','Stands alone, and it’s fun.']],
'marvel-infam':[['Civil War II event, which you can skip.','Civil War II event.']],
'marvel-one99':[['Conan is the best received; the rest are optional.','Conan is the best received.']],
'marvel-gotg':[['The Last Annihilation, a crossover you can skip.','the crossover The Last Annihilation.']],
'marvel-etern':[['Optional one-shots: Thanos Rises and Celestia after #6,','The one-shots Thanos Rises and Celestia go after #6,']],
'marvel-exo99':[['Read 2099 (2019) first if you want the lead-in.','2099 (2019) is the lead-in.']],
'marvel-axe':[['Three optional one-shots','Three one-shots']],
'dc-cw3':[['part of a larger Batman crossover, War Games, which you can skip.','part of War Games, a larger Batman crossover.']],
'dc-sb3':[[' Optional: not needed for the main story.','']],
'dc-sbm':[['Optional: not needed for the main story.','Stands alone.']],
'dc-sbt':[[' Optional: not needed for the main story.','']],
'dc-sb5':[['Optional: not needed for the main story.','Stands alone.']],
'dc-sbn':[['Optional: not needed for the main story.','Stands alone.']],
'dc-sbd':[['Optional: not needed for the main story.','Stands alone.']],
'dc-gl2':[['Follow the steps; skip the Corps column if you aren’t reading that series.','Follow the steps, which fit the three series together.']],
'dc-sb6':[[' Optional: not needed for the main story.','']],
'dc-sbc':[[' Optional: not needed for the main story.','']],
'dc-sbw':[[' Optional: not needed for the main story.','']],
'dc-sbk':[[' Optional: not needed for the main story.','']],
'dc-sbx':[[' Optional: not needed for the main story.','']],
'dc-arrow2':[['Start at #17; you can skip the issues before it.','Starts at #17, where Lemire’s run begins.']],
'dc-aqc':[[', so you can skip it.','.']],
'dc-inc3':[['The Special is an optional set of','The Special is a set of']],
'dc-ss1c':[[', so you can skip it.','.']],
'dc-jty1':[['You can skip #101–105, a short quiet stretch after it.','#101–105, a short quiet stretch, come after it.']],
'dc-jty2':[[', and skip the other tie-ins. You can also skip #118–124: Failsafe, at #125, is a fresh start.','. #118–124 come after it; Failsafe, at #125, is a fresh start.']],
'dc-bz3':[['are an optional side story.','are a side story.']]};
// Stories told apart by hand, and the one each was part of.
const BEFORE={'marvel-uxm1b':'marvel-uxm1','marvel-uxm2b':'marvel-uxm2','marvel-uwar':'marvel-uxm2','marvel-uxm2c':'marvel-uxm2'};
const PRESENT=/\btoday\b|\bnow\b(?! on)|\bcurrent(ly)?\b|still running|\bso far\b|\bnew(est)? ultimate|\bplanned\b|\bupcoming\b|\blatest\b|no firm date/i;
const need=[],one=(e,at)=>{const [k,n]=e.runs.at(at);return {name:e.parts[k][0],year:e.parts[k][1],n:n.split(' ').at(at)}};
const res={};
for(const p of ['marvel','dc']){const T=TL[p];const E=[];
 T.S.forEach(([,,,rows],section)=>rows.forEach(([id,l,t,iss,y,by,sum,how,main,x=''])=>{let list=parse(iss,id);const open=/#[\d]+\+/.test(iss);
  if(open)list=list.map(i=>/\+$/.test(i.n)?{...i,n:i.n.slice(0,-1)}:i);
  if(T.STEPS[id])list=steps(id,T.STEPS[id],list);
  if(open&&T.NEXT[id]){const i=list.at(-1);for(let n=+i.n+1;n<+T.NEXT[id][0].slice(1);n++)list.push({...i,n:String(n)})}
  const parts=[],runs=[];for(const i of list){let k=parts.findIndex(q=>q[0]==i.name&&q[1]==i.year);if(k<0)k=parts.push([i.name,i.year])-1;const r=runs.at(-1);if(r&&r[0]==k)r[1].push(i.n);else runs.push([k,[i.n]])}
  E.push({id:p+'-'+id,section,lane:l,...(x&&{also:[...x]}),...titles(t),when:text(y),years:years(y),by:text(by),about:text(sum),...(note(how)&&{how:note(how)}),...(main&&{main:1}),parts,runs:runs.map(([k,n])=>[k,n.join(' ')]),...(open&&{open:1}),...(T.OUT[id]&&{out:T.OUT[id]}),...(T.NEXT[id]&&{next:[T.NEXT[id][0].slice(1),T.NEXT[id][1]]})})}));
 const chapters=T.S.map(([t,lead,lanes])=>({title:SECTION[text(t)]??text(t),lead:text(lead).replace('Optional. ',''),lanes:[...lanes]}));
 // Marvel's first chapter starts before the artifact's does, with the two Avengers stories that lead up to The Kang Dynasty.
 if(p==='marvel'){if(!chapters[0].lead.startsWith('2000–04.'))throw new Error('The first Marvel chapter changed');chapters[0].lead=chapters[0].lead.replace('2000–04.','1998–2004.')}
 for(const n in SECTION)if(!Object.values(TL).some(t=>t.S?.some(([x])=>text(x)===n)))throw new Error('No such section: '+n);
 {const {from,list}=CHAPTERS[p];const rest=new Map(E.splice(E.findIndex(e=>e.section===from)).map(e=>[e.id,e]));chapters.length=from;
  for(const [title,lead,lanes,ids] of list){chapters.push({title,lead,lanes:[...lanes]});for(const id of ids.split(' ')){const e=rest.get(p+'-'+id);if(!e)throw new Error('Not in the artifact: '+id);rest.delete(e.id);E.push({...e,section:chapters.length-1})}}
  if(rest.size)throw new Error('Give these a chapter: '+[...rest.keys()].join(' '))}
 {const {first,list}=EXTRA[p];const own=(e,section)=>({...e,id:p+'-'+e.id,section,plain:false,author:''});
  for(const [after,e] of list){const at=E.findIndex(o=>o.id===p+'-'+after);if(at<0)throw new Error('Not in the artifact: '+after);E.splice(at+1,0,own(e,E[at].section))}
  if(first){const {list,...chapter}=first;for(const e of E)e.section++;chapters.unshift(chapter);E.unshift(...list.map(e=>own(e,0)))}
  // The artifact's first DC chapter is three here, each from a story on.
  if(p==='dc'){const cuts=[['ryo','Before Identity Crisis','1999–2004. New starts across the line, from Gotham and Metropolis to the Flash and the Teen Titans.'],['cw3','Identity Crisis','2004–05. A murder shakes the heroes, and Green Lantern begins again.'],['nyo','The road to Infinite Crisis','2004–05. The last stories before the event, some of them running alongside it.']];
   const at=cuts.map(([id])=>E.findIndex(e=>e.id==='dc-'+id)),end=E.findIndex(e=>e.section===2);if(at.some((n,i)=>n<0||n>=end||(i&&n<=at[i-1])))throw new Error('The first DC chapter changed');
   E.forEach((e,i)=>{if(i>=end)e.section+=2;else if(i>=at[0])e.section=i>=at[2]?3:i>=at[1]?2:1});
   chapters.splice(1,1,...cuts.map(([,title,lead])=>({title,lead,lanes:['n']})))}}
 for(const e of E){Object.assign(e,TIMELESS[e.id]);if(e.how)e.how=e.how.replace(/ ?Still running\./,'').trim();if(!e.how)delete e.how;
  const [a,b]=e.years;e.when=b===9999?`from ${a}`:a===b?String(a):`${a}–${String(a).slice(0,2)===String(b).slice(0,2)?String(b).slice(2):b}`;
  for(const f of ['title','about','how'])if(PRESENT.test(e[f]||''))throw new Error(`${e.id} speaks of the present: ${e[f]}`)}
 {const own=[];for(const e of E){const name=NAME[e.id];if(name){e.title=name;e.plain=false}
   const fix=NOTE[e.id];if(fix){if(!e.how?.includes(fix[0]))throw new Error('The note of '+e.id+' changed: '+e.how);e.how=e.how.replace(...fix)}
   const parts=SPLIT[e.id];if(!parts){own.push(e);continue}
   const all=e.runs.flatMap(([k,n])=>n.split(' ').map(x=>k+':'+x)),left=new Set(all);const {open,next,out,...rest}=e;
   parts.forEach(([id,title,spec,about,how],i)=>{const runs=[];for(const bit of spec.split(' ')){const [k,ns]=bit.split(':');const list=ns.split(',').flatMap(x=>{const m=/^(\d+)-(\d+)$/.exec(x);return m?Array.from({length:m[2]-m[1]+1},(_,j)=>String(+m[1]+j)).filter(n=>all.includes(k+':'+n)):[x]});
      for(const n of list)if(!left.delete(k+':'+n))throw new Error(`${e.id}: ${k}:${n} is not there, or twice`);const last=runs.at(-1);if(last&&last[0]===+k)last[1]+=' '+list.join(' ');else runs.push([+k,list.join(' ')])}
     const used=[...new Set(runs.map(r=>r[0]))].sort((a,b)=>a-b);
     const piece={...rest,id:id?p+'-'+id:e.id,of:e.id,title,plain:false,author:'',about:about||e.about,how:(how??(id?'':e.how)??'').trim(),parts:used.map(k=>e.parts[k]),runs:runs.map(([k,n])=>[used.indexOf(k),n]),...(i===parts.length-1&&{...(open&&{open}),...(next&&{next}),...(out&&{out})})};
     if(how===''||(!how&&!id))piece.how=id?'':(e.how??'');if(!piece.how)delete piece.how;own.push(piece)});
   if(left.size)throw new Error(`${e.id}: in no story: ${[...left].join(' ')}`)}
  E.splice(0,E.length,...own)}
 // By date of the first issue. Whole entries stay in their section; the later stories of a run go where their date puts them, in a later section if need be.
 {const D=DATES[p],date=e=>D[e.id.slice(p.length+1)],fixed=[],pieces=[];let at='';for(const id in D)if(!E.some(e=>e.id===p+'-'+id))throw new Error('No such story: '+p+'-'+id);
  for(const e of E){if(e.of){if(!date(e))throw new Error('No date: '+e.id);pieces.push(e)}else{at=date(e)??at;fixed.push([e,at])}}
  fixed.sort((a,b)=>a[0].section-b[0].section||(a[1]<b[1]?-1:a[1]>b[1]?1:0));
  const before=E.map(e=>e.id).filter(id=>fixed.some(([e])=>e.id===id)),after=fixed.map(([e])=>e.id);if(process.env.LOG)after.forEach((id,i)=>{if(i&&before.indexOf(after[i-1])>before.indexOf(id))console.log('earlier than before:',id,'<',after[i-1])});
  for(const e of pieces.sort((a,b)=>date(a)<date(b)?-1:date(a)>date(b)?1:0)){const t=date(e),mine=pieces.filter(o=>o.of===e.of),next=mine[mine.indexOf(e)+1];
   let i=fixed.findIndex(([o,d])=>o.section>=e.section&&d>t);if(i<0)i=fixed.length;
   // At the turn of a section, a story closes the one it started in rather than opening the next.
   e.section=Math.max(e.section,i?fixed[i-1][0].section:0);
   const end=END[e.id]??(next?new Date(new Date(date(next))-30*864e5).getUTCFullYear():e.years[1]);e.years=[+t.slice(0,4),Math.max(end,+t.slice(0,4))];
   const [a,b]=e.years;e.when=b===9999?`from ${a}`:a===b?String(a):`${a}–${String(b).slice(2)}`;fixed.splice(i,0,[e,t])}
  for(const {date:t,entry:e} of MORE[p].toSorted((a,b)=>a.date<b.date?-1:a.date>b.date?1:0)){let i=AFTER[e.id]?fixed.findIndex(([o])=>o.id===AFTER[e.id])+1:fixed.findIndex(([,d])=>d>t);if(i<0)i=fixed.length;if(!i)throw new Error('No such story: '+AFTER[e.id]);
   for(const f of ['about','how'])if(PRESENT.test(e[f]))throw new Error(`${e.id} speaks of the present: ${e[f]}`);
   const [a,b]=e.years;fixed.splice(i,0,[{...e,section:fixed[i-1][0].section,when:a===b?String(a):a<2000&&b>=2000?`${a}–${b}`:`${a}–${String(b).slice(2)}`},AFTER[e.id]?fixed[i-1][1]:t])}
  // The highly rated ones name their chapter, so an event's side stories stay with it. They go in last, so the rest keeps its order.
  for(const {date:t,entry:e,section} of RATED[p].toSorted((a,b)=>a.date<b.date?-1:a.date>b.date?1:0)){let i=fixed.findIndex(([o,d])=>o.section>section||(o.section===section&&d>t));if(i<0)i=fixed.length;
   for(const f of ['about','how'])if(PRESENT.test(e[f]))throw new Error(`${e.id} speaks of the present: ${e[f]}`);
   const [a,b]=e.years;fixed.splice(i,0,[{...e,section,when:a===b?String(a):`${a}–${String(b).slice(2)}`},t])}
  for(const [e] of fixed){const w=WINDOW[e.id];if(w)e.sold=[w[0]??null,w[1]??null]}
  E.splice(0,E.length,...fixed.map(([e])=>e))}
 // Taken out on request: rated under 6.5 by both critics and readers.
 {const DROP={marvel:['jms3','uend','mk99'],dc:[]}[p].map(id=>p+'-'+id),CUT={marvel:{'marvel-bndf':{title:'Amazing Spider-Man, Grim Hunt / Origin of the Species',about:'A family of hunters wants a spider.',runs:[[0,'634 635 636 637 642 643 644 645 646 647']]}},dc:{}}[p];
  for(const id of [...DROP,...Object.keys(CUT)])if(!E.some(e=>e.id===id))throw new Error('No such story: '+id);
  E.splice(0,E.length,...E.filter(e=>!DROP.includes(e.id)).map(e=>({...e,...CUT[e.id]})))}
 if(process.env.NEED){need.push(...E.map(e=>({p,id:e.id,title:e.title,section:e.section,first:one(e,0),last:one(e,-1),years:e.years,split:!!e.of})));continue}
 // "Batman: Hush" is a story in Batman, unlike "Superman: Birthright", which is a series: those keep their colon.
 const series=E.flatMap(e=>e.parts.map(q=>q[0]));for(const e of E){const m=/^([^:,]+): (.+)$/.exec(e.title);if(m&&!m[2].includes(', ')&&!series.some(n=>n.startsWith(e.title)))e.title=`${m[1]}, ${m[2]}`}
 // Entries without a story name are numbered when they go on with the same series or the same author's run.
 const groups=[];for(const e of E)if(e.plain){const first=e.parts[0];const g=groups.find(g=>g.title===e.title&&g.list.some(o=>(e.author&&o.author===e.author)||(!e.author&&!o.author)||(first[1]&&o.parts[0][0]===first[0]&&o.parts[0][1]===first[1])));g?g.list.push(e):groups.push({title:e.title,list:[e]})}
 for(const {title,list} of groups)if(list.length>1)list.forEach((e,i)=>e.title=`${title} (Part ${i+1})`);
 const begun={};for(const e of E)e.parts=e.parts.map(([name,year,by],k)=>{if(e.more)return [name,year,by];if(year){begun[name]=year;return name==='New Avengers'&&year===2005?[name,year,2004]:[name,year]}
  const own=START[name]&&START[name].findLast(x=>x[0]<=e.years[0]);if(own)return [name,null,own[1]];
  const first=e.runs.some(r=>r[0]===k&&r[1].split(' ').includes('1'));if(first&&(e.parts.length===1||e.years[0]===e.years[1]))begun[name]=e.years[0];else if(first)delete begun[name];
  return begun[name]?[name,null,begun[name]]:[name,null]});
 for(const e of E)e.parts=e.parts.map(([name,year,began])=>{const w=e.more&&began?began:writers(e,name);if(e.more)began=undefined;return w?[name,year,began??null,w]:[name,year,...(began?[began]:[])]});
 for(const id in WROTE)if(id.startsWith(p)){const es=E.filter(e=>(e.of??e.id)===id);for(const n in WROTE[id])if(!es.some(e=>e.parts.some(q=>q[0]===n)))throw new Error(id+': '+n)}
 for(const e of E){delete e.plain;delete e.author;delete e.more;e.of??=BEFORE[e.id];if(!e.of||e.of===e.id)delete e.of}
 for(const e of E){if(e.how)e.how=e.how.replace(/^Optional\. /,'');for(const [old,to] of REWORD[e.id]??[]){if(!e.how?.includes(old))throw new Error('The note of '+e.id+' changed: '+e.how);e.how=e.how.replace(old,to)}}
 for(const id in REWORD)if(id.startsWith(p)&&!E.some(e=>e.id===id))throw new Error('No such story: '+id);
 const map=JSON.parse(JSON.stringify(T.map));
 if(p==='dc'){delete map.dot;map.from=1987;map.years.unshift(1987);map.uni.find(u=>u[0]==='n')[1][0][0]=1987}
// Worlds go by their names and numbers, from Wikipedia's and the fandom wikis' lists. One with three stories or more has a line of its own.
 const WORLDS={dc:{f:'Flashpoint',a:'(Absolute) Earth-Alpha',o:'(Alternate) Earths'},marvel:{m:'Earth-616',u:'(Ultimate) Earth-1610',n:'(Ultimate) Earth-6160',f:'(2099) Earth-928',o:'(Alternate) Earths'}}[p];
 // [key, name, colour, stories]
 const OWN={dc:[['d55','(DCeased) Earth-55','#7bc41c','dceased-2019 dceased-the-unkillables-2020 dceased-hope-at-worlds-end-2020 dceased-dead-planet-2020 dceased-war-of-the-undead-gods-2022'],
  ['wk','White Knight','#b45cff','wk cwk batman-white-knight-presents-harley-quinn-2020 bwk'],['mil','(Milestone) Earth-93','#f5b700','static-2021 icon-rocket-2021 hardware-2021'],
  ['dks','(Dark Knights of Steel) Earth-118','#b07d4f','dark-knights-of-steel-2021 dark-knights-of-steel-allwinter-2024 dark-knights-of-steel-ii-2026'],
  ['e1','(Earth One) Earth-1','#22d3ee','superman-earth-one batman-earth-one teen-titans-earth-one wonder-woman-earth-one green-lantern-earth-one']],
  marvel:[['max','(MAX) Earth-200111','#b07d4f','pmax pmaxb pmaxc pmaxd pmaxe pmj pmj2 furym punisher-soviet-2019 wih gfury'],['e65','(Spider-Gwen) Earth-65','#ff8a1f','gwen gwen2 gwen2b gwen3']]}[p];
 // Stories that were on the wrong line: two that stand outside the main continuity, and one that ends a New Earth story.
 const MOVED={dc:{tj:'o',bcw:'o',tlhw:'n'},marvel:{}}[p];
 for(const [key,,,ids] of OWN)for(const id of ids.split(' '))MOVED[id]=key;
 for(const id in MOVED){const e=E.find(o=>o.id===p+'-'+id);if(!e)throw new Error('No such story: '+id);e.lane=MOVED[id]}
 // Colours that differ from the artifact's: the dotted line is the same grey on both maps, and Battleworld is Doom's green.
 const COLORS={dc:{o:'#8d99ae'},marvel:{o:'#8d99ae',b:'#16a34a',f:'#22d3ee'}}[p];
 const lanes=Object.entries(T.L).map(([key,[name,color,x]])=>({key,name:WORLDS[key]??name,color:COLORS[key]??color,x}));
 lanes.splice(lanes.findIndex(l=>l.key==='o'),0,...OWN.map(([key,name,color])=>({key,name,color,x:68})));
 // The stretches of years that a line's stories cover.
 const spans=key=>E.filter(e=>e.lane===key).map(e=>[e.years[0],Math.min(e.years[1]+.9,map.end)]).sort((a,b)=>a[0]-b[0]).reduce((all,[a,b])=>{const last=all.at(-1);if(last&&a<=last[1]+.2)last[1]=Math.max(last[1],b);else all.push([a,b]);return all},[]);
 for(const [key] of OWN)map.uni.splice(map.uni.findIndex(u=>u[0]==='o'),0,[key,spans(key),[[lanes.find(l=>l.key===key).name,spans(key)[0][0],'start',-14]]]);
 // The dotted line of the one-off worlds goes without a name on the map.
 {const o=map.uni.find(u=>u[0]==='o');o[1]=spans('o');o[2]=[]}
 if(p==='dc'){const f=map.uni.find(u=>u[0]==='f');f[2]=[['',2012.6,'start',5]]}
 // Every label on the map is its world's name.
 for(const [key,,labels] of map.uni)for(const label of labels)label[0]=lanes.find(l=>l.key===key).name;
 if(map.box)map.box.label=lanes.find(l=>l.key===map.box.lane).name;
 [map.Y,map.h]=p==='dc'?[{n:58,p:58,f:110,a:162,d55:214,wk:266,mil:318,dks:370,e1:422,o:474},532]:[{f:45,m:115,u:170,n:235,k:290,max:342,e65:394,o:446},503];
res[p]={name:T.name,lanes,map,sections:chapters,entries:E,sources:[...T.sources.matchAll(/<a href="([^"]+)">(.*?)<\/a>/g)].map(m=>[text(m[2]),m[1].replace(/&amp;/g,'&')])}}
if(process.env.NEED){fs.writeFileSync(process.env.NEED,JSON.stringify(need));process.exit()}
if(out)fs.writeFileSync(out,`// The reading order of the "Timeline - Marvel and DC" artifact, issue by issue. Made by scripts/timeline.cjs: change the artifact or that script, then run it again.\n// parts: [series, first year]. runs: [part, issue numbers], in reading order.\nimport type { TimelineData } from './timeline.ts';\nexport const TIMELINE: Record<'marvel' | 'dc', TimelineData> = ${JSON.stringify(res)};\n`);
if(process.env.LOG){console.log(log.join('\n'));for(const p in res)for(const e of res[p].entries)console.log(e.id,'|',e.title,'|',e.parts.map(q=>q.join('/')).join('; '),'|',e.runs.length>8?e.runs.length+' runs':JSON.stringify(e.runs).slice(0,160));for(const p in res)console.log(p,res[p].entries.length,res[p].entries.reduce((n,e)=>n+e.runs.reduce((m,r)=>m+r[1].split(' ').length,0),0),'issues')}
