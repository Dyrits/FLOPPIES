// Long runs told apart by their named stories. For each entry: [id ('' keeps the entry's own), title, issues as "part:numbers" of that entry, about, how].
// An empty `about` or `how` keeps what the entry said. Every issue has to be in exactly one story, or the script stops.
const SPLIT={
'marvel-av1':[
 ['','Avengers, Avengers World / Everything Dies','0:1-3 1:1-6 0:4-6','','The premise of the whole saga is in New Avengers #1–3.'],
 ['av1w','Avengers, The Last White Event / Prelude to Infinity','1:7-13 0:7 1:14-17','The Avengers face signs that something much bigger is coming.','Read Avengers World / Everything Dies first. Stop before Infinity #1.']],
'marvel-av2':[
 ['','Avengers, Adapt or Die / Other Worlds','0:24 1:13-15 0:25-28 1:16-17','','Read Infinity first.'],
 ['av2i','Avengers, Infinite Avengers / A Perfect World','0:29-34 1:18-23','Some of the Avengers are sent far from home, while the others face what their choices cost.','Read Adapt or Die / Other Worlds first. Original Sin (#1–8) runs alongside Avengers #29–34. New Avengers Annual #1 and Avengers #34.1 and #34.2 are side stories, so pause here for them.']],
'marvel-alias':[
 ['','Alias, Alias Investigations / B Level','0:1-10','','Easy to start here. Close in mood to Bendis’s Daredevil.'],
 ['alias2','Alias, Rebecca, Please Come Home / The Underneath','0:11-21','Jessica looks for two missing girls, and one of them is a young Spider-Woman.','Read B Level first.'],
 ['alias3','Alias, The Secret Origin of Jessica Jones / Purple','0:22-28','Where Jessica comes from, and the man she has never got over.','The end of the series, and its high point. Good before New Avengers. Content warning: abuse.']],
'marvel-ult1':[
 ['','The Ultimates, Super-Human','0:1-6','','Homeland Security follows on directly.'],
 ['ult1b','The Ultimates, Homeland Security','0:7-13','The team comes together, and learns who it is really up against.','Read Super-Human first. The Ultimates 2 comes further down.']],
'marvel-ult2':[
 ['','The Ultimates 2, Gods and Monsters','0:1-6 1:1','','The direct sequel to The Ultimates.'],
 ['ult2b','The Ultimates 2, Grand Theft America','0:7-13','There is a traitor on the team, and the country pays for it.','Read Gods and Monsters first. The end of Millar’s story.']],
'marvel-ddb3':[
 ['','Daredevil, Golden Age / Decalogue','0:66-75','An old crime lord gets out of prison, and the people of Hell’s Kitchen talk about their guardian.','Read The Widow first.'],
 ['ddb3b','Daredevil, The Murdock Papers','0:76-81','','Read Golden Age / Decalogue first. The end of the run; Ed Brubaker’s continues directly from here.']],
'marvel-shield':[
 ['','S.H.I.E.L.D., Architects of Forever','0:1-6'],
 ['shield2','S.H.I.E.L.D., The Human Machine','1:1-6','','Read Architects of Forever first. The last two issues only arrived in 2018.']],
'marvel-miles3':[
 ['','Miles Morales: Ultimate Spider-Man, Revival','0:1-3 1:200 2:1-7','','The three Cataclysm issues run alongside Cataclysm.'],
 ['miles3b','Miles Morales: Ultimate Spider-Man, Revelations','2:8-12','Miles tells someone his secret, and learns that he was not the only one with a secret.','Read Revival first, and finish this before Secret Wars.']],
'marvel-ddwaid':[
 ['','Daredevil (Part 1)','0:1-15','','An easy place to start. #11 is the third part of The Omega Effect, a crossover with Avenging Spider-Man and The Punisher.'],
 ['ddwaidb','Daredevil (Part 2)','0:16-27','Matt and Foggy fall out, and someone has been planning Daredevil’s downfall for a long time.','Read Part 1 first.'],
 ['ddwaidc','Daredevil (Part 3)','0:28-36','A racist group has worked its way into the city’s courts.','The end of the series, which goes on with a new #1 in Devil at Bay.']],
'marvel-hawk':[
 ['','Hawkeye, My Life as a Weapon / Little Hits','0:1-11'],
 ['hawkb','Hawkeye, L.A. Woman / Rio Bravo','0:12-22','Kate heads west, Clint’s brother turns up, and the Tracksuits come for the building.','Read Little Hits first. The two stories take turns, so keep to number order.']],
'marvel-milesm':[
 ['','Spider-Man, Civil War II','0:1-11','','Read it after Secret Wars. Same writer as his first series. #6–10 tie into Civil War II.'],
 ['milesm2','Spider-Man, Sitting in a Tree','0:12-21','Miles follows his father to another world, and meets Spider-Gwen.','#12–14 cross over with Spider-Gwen #16–18.'],
 ['milesm3','Spider-Man, Sinister Six Reborn','0:234-240','His uncle has a new team and an old plan.','The numbering jumps from #21 to #234. The end of Bendis’s run.']],
'marvel-bwid':[
 ['','Black Widow, The Ties That Bind','0:1-5'],
 ['bwid2','Black Widow, I Am the Black Widow / Die by the Blade','0:6-15','Natasha settles in San Francisco, and puts a team together.','Read The Ties That Bind first.']],
'marvel-ddend':[
 ['','Devil’s Reign','0:1-6 1:1','','Read Lockdown first. The Omega one-shot is the epilogue.'],
 ['ddrf','Daredevil, The Red Fist Saga','2:1-14','Matt and Elektra raise an army against the Hand.','Read Devil’s Reign first. The end of the run that began in 2019.']],
'dc-wwr1':[
 ['hiket','Wonder Woman: The Hiketeia','0:1','A young woman asks Diana for shelter, and Batman is looking for her.','Stands alone.'],
 ['','Wonder Woman, Down to Earth / Bitter Rivals','1:195-205','','Easy to start here.']],
'dc-jsab':[
 ['','Justice Society of America, Thy Kingdom Come','0:9-22','','Links to Kingdom Come, but you don’t need that book first.'],
 ['jsac','Justice Society of America, Black Adam and Isis','0:23-26','Black Adam’s wife is back, and she isn’t the woman he lost.','A separate story by the same writer. #26 is his last issue.']],
'dc-sx3':[
 ['','Secret Six, Danse Macabre / Cats in the Cradle','0:67 1:17-24','','Start with Suicide Squad #67. For adult readers.'],
 ['sx4','Secret Six, The Reptile Brain / The Darkest House','1:25-28 2:896 1:29-30 3:19 1:31-36','Two rival teams, a savage land, and then hell itself.','The end of the series. Action Comics #896 and Doom Patrol #19 are where the story needs them. For adult readers.']],
'dc-fw':[
 ['','The Flash, Lightning Strikes Twice / The Speed of Darkness','0:1 1:1-13','','Easy to start here.'],
 ['fw2','The Flash, Rogues Reloaded / Sins of the Father','1:14-20','The Rogues come back for one last job.','Read Lightning Strikes Twice first. The Button follows #20.']],
'dc-fwb':[
 ['','The Flash, Running Scared / Negative','0:23-32','','Read The Button first.'],
 ['fwb2','The Flash, A Cold Day in Hell / Perfect Storm','0:33-45','Murder in a prison full of Rogues, then Grodd wants all the speed there is.','Read Running Scared / Negative first. #33 ties into Dark Nights: Metal.']],
'dc-jls':[
 ['','Justice League, No Justice / The Totality','0:1-4 1:1-9'],
 ['jlsa','Justice League, Drowned Earth / Escape from Hawkworld','1:10-18 2:1','The oceans rise against the surface, and Hawkgirl looks for her past.','Read The Totality first. #10–12 are half of Drowned Earth, a crossover with Aquaman.']],
'dc-jlsb':[
 ['','Justice League, The Sixth Dimension / Apex Predator','0:19-28','The League looks for a better future in the wrong place, while Luthor changes himself.',' '],
 ['jlsc','Justice League, Justice/Doom War','0:29-39','','Read Apex Predator first. Leads towards Death Metal.']],
'dc-nw':[
 ['','Nightwing, Leaping into the Light / Fear State','0:78-86 1:1','','Easy to start here. #84–86 tie into Batman, Fear State.'],
 ['nw2','Nightwing, Get Grayson / The Battle for Blüdhaven’s Heart','0:87-96','There is a price on Dick’s head, and Blockbuster has had enough of him.','Read Leaping into the Light first. After #89, read Superman: Son of Kal-El #9.']],
'dc-wws':[
 ['','Superman, Warworld Rising','0:1030-1035 3:1-4','Refugees arrive with Superman’s crest, and he puts together a team to follow them back.','Superman and the Authority is the last step before the departure.'],
 ['wws2','Superman, The Warworld Saga','0:1036-1046 1:1 2:1 4:1','','Read Warworld Rising first, and Warworld Apocalypse last.']],
'dc-nwb':[
 ['','Nightwing, Power Vacuum / Rise of the Underworld','0:97-98 1:1 0:99-105','','Follows Dark Crisis.'],
 ['nwc','Nightwing, The Crew of the Crossed / Fallen Grayson','0:106-118','Pirates from Dick’s past, then a fall that Heartless has long prepared.','Read Rise of the Underworld first. Ends just before DC All In.']],
'marvel-usm1':[
 ['','Ultimate Spider-Man, Power and Responsibility / Learning Curve','0:1-13'],
 ['usm1b','Ultimate Spider-Man, Double Trouble / Legacy','0:14-27','Doctor Octopus and Kraven come for Peter, and so does the Green Goblin.','Read Power and Responsibility / Learning Curve first.'],
 ['usm1c','Ultimate Spider-Man, Public Scrutiny / Venom','0:28-39,½','Someone is ruining Spider-Man’s name, and an old friend has something to show Peter.','Read Double Trouble / Legacy first. #½ is a short extra.']],
'marvel-ddb':[
 ['','Daredevil, Wake Up / Underboss','0:16-19,26-31','','#16–19 are Wake Up, a separate story in David Mack’s experimental style.'],
 ['ddb1b','Daredevil, Out / The Trial of the Century','0:32-40','A newspaper learns who Daredevil is.','Read Underboss first.']],
'marvel-wff':[
 ['','Fantastic Four, Imaginauts / Unthinkable','0:60-70,500-502','','Easy to start here. The numbering jumps from #70 to #500 because Marvel went back to the original series’ count.'],
 ['wffb','Fantastic Four, Authoritative Action / Hereafter','0:503-513','Reed makes a decision that the whole world objects to.','Read Unthinkable first.'],
 ['wffc','Fantastic Four, Disassembled / Rising Storm','0:514-524','The family tries to find its way back, just as Galactus takes an interest.','The end of the run.']],
'marvel-ddb2':[
 ['','Daredevil, Lowlife / Hardcore','0:41-50'],
 ['ddb2b','Daredevil, The King of Hell’s Kitchen / The Widow','0:56-65','Matt has changed the rules of his neighbourhood, and the bill arrives.','Read Hardcore first. #51–55 are a separate story.']],
'marvel-usm':[
 ['','Ultimate Spider-Man, Irresponsible / Cats & Kings','0:40-45,47-53','A new mutant, a new thief and an old crime lord.','#46 is left out here because it opens Ultimate Six.'],
 ['usix','Ultimate Six','0:46 1:1-7','Five of the worst people Peter has met get out of prison, and they want a sixth.','Read Irresponsible / Cats & Kings up to #45 and The Ultimates first. Ultimate Spider-Man #46 is the prologue.'],
 ['usmb','Ultimate Spider-Man, Hollywood / Carnage / Superstars','0:54-71','Peter’s life becomes a film, and then something much worse.','Read Cats & Kings first.']],
'marvel-pmax':[
 ['','Punisher MAX, Born / In the Beginning / Kitchen Irish','0:1-4 1:1-12'],
 ['pmaxb','Punisher MAX, Mother Russia / Up Is Down and Black Is White','1:13-24','A mission behind enemy lines, then an attack on the one thing Frank still holds dear.',' '],
 ['pmaxc','Punisher MAX, The Slavers / Barracuda','1:25-36','Frank goes after human traffickers, then meets a man as tough as he is.','For adult readers. The Slavers is the high point, and very dark.'],
 ['pmaxd','Punisher MAX, Man of Stone / Widowmaker','1:37-49','Old enemies follow Frank to Afghanistan, and five widows want him dead.','Read Mother Russia first. For adult readers.'],
 ['pmaxe','Punisher MAX, Long Cold Dark / Valley Forge, Valley Forge','1:50-60','Barracuda is back, and the army sends its best to bring Frank in.','The end of Garth Ennis’s run, so read the stories before it first. For adult readers.']],
'marvel-axm':[
 ['','Astonishing X-Men, Gifted / Dangerous','0:1-12','','The easiest way into the X-Men.'],
 ['axmb','Astonishing X-Men, Torn','0:13-18','An enemy inside the mansion takes the team apart.','Read Gifted / Dangerous first. Leads straight into Unstoppable.'],
 ['axmc','Astonishing X-Men, Unstoppable','0:19-24 1:1','A planet fears one of the X-Men, and with reason.','Read Torn first. Giant-Size #1 is the ending.']],
'marvel-bna1':[
 ['','New Avengers, Breakout / The Sentry','0:1-10'],
 ['bna1b','New Avengers, Ronin / The Collective','0:11-20','A mission to Japan, then a force of nature heading for home.','Read Breakout / The Sentry first. The Collective follows House of M.'],
 ['bna1c','New Avengers, Disassembled / Revolution','0:21-31','The team during and after Civil War.','#21–25 run alongside Civil War, one member at a time.']],
'marvel-usm3':[
 ['','Ultimate Spider-Man, Hobgoblin / Warriors','0:72-85'],
 ['usm3b','Ultimate Spider-Man, Silver Sable / Deadpool','0:86-90 1:1 0:91-96 1:2','Two hunters for hire, one after the other.','Read Hobgoblin / Warriors first.'],
 ['usm3c','Ultimate Spider-Man, Clone Saga / Ultimate Knights','0:97-111','A short, new take on a famous story, then an alliance against the Kingpin.','Read Silver Sable / Deadpool first.']],
'marvel-usm4':[
 ['','Ultimate Spider-Man, Death of a Goblin / Spider-Man and His Amazing Friends','0:112-122','','A new artist, Stuart Immonen, takes over.'],
 ['usm4b','Ultimate Spider-Man, War of the Symbiotes / Ultimatum','0:123-128 1:3 0:129-133 2:1-2','Venom returns, then a disaster hits New York.','Runs alongside Ultimatum. Requiem comes last.'],
 ['usm4c','Ultimate Comics Spider-Man, The New World According to Peter Parker / Chameleons','3:1-15','Six months later, life at Aunt May’s house is crowded.','A relaunch at #1. Leads to Death of Spider-Man.']],
'marvel-ironf':[
 ['','The Immortal Iron Fist, The Last Iron Fist Story','0:1-7'],
 ['ironfb','The Immortal Iron Fist, The Seven Capital Cities of Heaven','0:8-16','A tournament between seven mystical cities, and a plot behind it.','Read The Last Iron Fist Story first.']],
'marvel-nova07':[
 ['','Nova, Annihilation: Conquest / Knowhere','0:1-12 1:1','','Read Annihilation first. #4–12 run alongside Annihilation: Conquest.'],
 ['nova07b','Nova, Secret Invasion / Nova Corps','0:13-22','Richard Rider comes home, and finds that the Corps may return.','Read Knowhere first.'],
 ['nova07c','Nova, War of Kings / Realm of Kings','0:23-36','A war between empires leaves a hole in space.','#23–28 run alongside War of Kings. Leads into The Thanos Imperative.']],
'marvel-gotg08':[
 ['','Guardians of the Galaxy, Legacy / War of Kings','0:1-19'],
 ['gotg08b','Guardians of the Galaxy, Realm of Kings','0:20-25','The team deals with its losses, and with what came through the hole in space.','Read War of Kings first. Leads into The Thanos Imperative.']],
'marvel-bnd':[
 ['','Amazing Spider-Man, Brand New Day','0:546-558'],
 ['bndp','Amazing Spider-Man, Paparazzi / Kraven’s First Hunt','0:559-567','Peter turns to celebrity photography, and someone from Kraven’s family arrives in New York.','Read Brand New Day first.'],
 ['bndb','Amazing Spider-Man, New Ways to Die / Death and Dating','0:568-583','Norman Osborn comes to town, and Harry’s engagement goes wrong.','New Ways to Die is #568–573.'],
 ['bndc','Amazing Spider-Man, Election Day / American Son','0:584-599','New York votes, and the Osborn family settles accounts.','Runs through Dark Reign. American Son is #595–599.'],
 ['bndd','Amazing Spider-Man, Red-Headed Stranger / Return of the Black Cat','0:600-611','Mary Jane is back, and so is the Black Cat.','#600 is a long anniversary issue.'],
 ['bnde','Amazing Spider-Man, The Gauntlet (Electro to Mysterio)','0:612-621','Electro, Sandman, the Rhino and Mysterio come at Peter one after the other, each more dangerous than he remembers.','The first half of The Gauntlet, the high point of this era.'],
 ['bnde2','Amazing Spider-Man, The Gauntlet (Vulture to Lizard)','0:622-633','The Vulture, Morbius, the Juggernaut and the Lizard take their turn.','Read the first half of The Gauntlet first. Leads straight into Grim Hunt.'],
 ['bndf','Amazing Spider-Man, Grim Hunt / One Moment in Time / Origin of the Species','0:634-647','A family of hunters wants a spider, and Peter faces an old choice.','Read The Gauntlet first. Leads straight into Big Time.']],
'marvel-bna3':[
 ['','New Avengers, Dark Reign','0:48-54','The team works in hiding while its enemies hold the power.',' '],
 ['bna3b','New Avengers, Powerloss / Siege','0:55-64 1:1','The team loses its powers just before the decisive battle.','#61–64 run alongside Siege (2010); read the Finale after it.']],
'marvel-sw':[
 ['','Secret Warriors, Nick Fury, Agent of Nothing / God of Fear, God of War','0:1-10'],
 ['swb','Secret Warriors, Wake the Beast / The Last Ride of the Howling Commandos','0:11-16 1:1 0:17-19','Fury’s war with Hydra and Leviathan comes into the open.','Read the first story before it. The Siege one-shot goes after #16.'],
 ['swc','Secret Warriors, Night / Wheels Within Wheels','0:20-28','Fury’s plan, from the very beginning to the very end.','The end of the series.']],
'marvel-ff1':[
 ['','Fantastic Four, Solve Everything / Prime Elements','0:570-578'],
 ['ff1b','Fantastic Four, The Future Foundation / Three','0:579-588','Reed starts a school, and one of the four won’t come home.','Read Solve Everything / Prime Elements first.'],
 ['ff1c','Future Foundation, Tomorrow','1:1-5','The family goes on, in white, with an unexpected guest.','Read Three first. The series is called FF, short for Future Foundation.']],
'marvel-ff2':[
 ['','Future Foundation, Supremacy / All Hope Lies in Doom','0:6-16','Four cities, two armies and a doorway that should have stayed shut.','Read Tomorrow first.'],
 ['ff2b','Fantastic Four, Forever','1:600-604','The war that everything has been leading to.','Read Future Foundation #11 first. Alternate with it from here on.'],
 ['ff2c','Fantastic Four and Future Foundation, Foundation','0:17-23 1:605,605.1,606-611','The family looks ahead, and says goodbye.','The end of Hickman’s run.']],
'marvel-uxf':[
 ['','Uncanny X-Force, The Apocalypse Solution / Deathlok Nation','0:1-7','','Easy to start here. Dark.'],
 ['uxfb','Uncanny X-Force, The Dark Angel Saga','0:8-19','One of the team is turning into the enemy they were formed to stop.','The high point of the series. Partly set in the Age of Apocalypse world; no need to read the 1995 event first.'],
 ['uxfc','Uncanny X-Force, Otherworld / Final Execution','0:20-35','Everything the team did in secret comes back to it.','Read The Dark Angel Saga first. The end of the series.']],
'marvel-slott':[
 ['','Amazing Spider-Man, Big Time','0:648-665','','Easy to start here.'],
 ['slottb','Amazing Spider-Man, Spider-Island / Flying Blind','0:666-677','Suddenly all of Manhattan has spider powers.','Spider-Island is #666–673.'],
 ['slottc','Amazing Spider-Man, Trouble on the Horizon / Ends of the Earth','0:678-687','Doctor Octopus has a last plan, and it covers the whole planet.','Ends of the Earth is #682–687.'],
 ['slottd','Amazing Spider-Man, No Turning Back / Danger Zone','0:688-697','The Lizard returns, and two Hobgoblins want the same job.','Leads straight into The Superior Spider-Man.']],
'marvel-loki':[
 ['','Loki, Fear Itself / Fear Itself Fallout','0:622-631','','Best after Thor (2007) and Siege (2010). #622–626 tie into Fear Itself.'],
 ['lokit','Loki, The Terrorism Myth / The Manchester Gods','0:632-641','Loki takes on a threat made of fear, then a war in another world.','Read Fear Itself / Fear Itself Fallout first.'],
 ['lokib','Loki, Everything Burns','1:18 0:642 1:19 0:643 1:20 0:644 1:21 0:645','Every trick that Loki ever played catches up with him and his brother.','Read The Terrorism Myth / The Manchester Gods first. The two series take turns.']],
'marvel-miles1':[
 ['','Miles Morales: Ultimate Spider-Man, Who Is Miles Morales?','0:4 1:1-12','',' '],
 ['spmen','Spider-Men','2:1-5','Miles meets the Peter Parker of 616.','Read Miles’s first stories before it.']],
'marvel-ssm':[
 ['','The Superior Spider-Man, Dying Wish / My Own Worst Enemy / A Troubled Mind','0:698-700 1:1-10','','Avoid spoilers for this one. Start with Amazing Spider-Man #698–700.'],
 ['ssmb','The Superior Spider-Man, No Escape / Necessary Evil','1:11-21','The new Spider-Man is efficient, and people start to ask why.','Read A Troubled Mind first.'],
 ['ssmc','The Superior Spider-Man, Superior Venom / Goblin Nation','1:22-33','An army has grown in the dark, and the bill arrives.','The main story ends with #31; #32–33 are a prologue to Spider-Verse.']],
'marvel-msm':[
 ['','Ms. Marvel, No Normal / Generation Why','0:1-11','','Easy to start here.'],
 ['msmb','Ms. Marvel, Crushed / Last Days','0:12-19','Kamala has a crush, and then the world is about to end.','Read Generation Why first. #16–19 lead up to Secret Wars.']],
'marvel-ddwaid2':[
 ['','Daredevil, Devil at Bay / West-Case Scenario','0:1-10'],
 ['ddwaid2b','Daredevil, The Daredevil You Know / The Autobiography of Matt Murdock','0:11-18','Matt has nothing left to hide, and an old enemy knows it.','The end of Waid’s run.']],
'marvel-strange':[
 ['','Doctor Strange, The Way of the Weird / The Last Days of Magic','0:1-10'],
 ['strangeb','Doctor Strange, Blood in the Aether / Mister Misery','0:11-20','With his magic all but gone, every old enemy comes to collect.','Read The Last Days of Magic first.']],
'marvel-s99b':[
 ['','Spider-Man 2099, Smack to the Future / Gods and Women','0:1-10'],
 ['s99c','Spider-Man 2099, Civil War II / Apocalypse Soon / Back to the Future, Shock!','0:11-25','Miguel’s future keeps changing, and he goes back to repair it.','Read Gods and Women first. The end of the series.']],
'marvel-gwen2':[
 ['','Spider-Gwen, Greater Power / Spider-Women','0:1-8','','The series restarts at #1 after Secret Wars. #7–8 are part of the Spider-Women crossover.'],
 ['gwen2b','Spider-Gwen, Weapon of Choice / Sitting in a Tree','0:9-18','Gwen gets her powers back at a price, and then a visitor from another world.','Read Greater Power first. #16–18 cross over with Miles in Spider-Man (2016) #12–14.'],
 ['gwen3','Spider-Gwen, Predators / Gwenom / The Life of Gwen Stacy','0:19-34','Gwen loses control, and has to answer for it.','Read Weapon of Choice first. The end of the series.']],
'marvel-mthor':[
 ['','The Mighty Thor, Thunder in Her Veins / Lords of Midgard','0:1-12'],
 ['mthorb','The Mighty Thor, The Asgard/Shi’ar War / The War Thor','0:13-23','Two groups of gods go to war, and another hammer turns up.','Read Lords of Midgard first.'],
 ['mthorc','The Mighty Thor, The Death of the Mighty Thor','0:700-706','Jane Foster has to choose between the hammer and her life.','The numbering jumps from #23 to #700. Leads into Thor, God of Thunder Reborn.']],
'marvel-specs':[
 ['','Peter Parker: The Spectacular Spider-Man, Into the Twilight / Most Wanted','0:1-6,297-300','','The numbering jumps from #6 to #297.'],
 ['specsb','Peter Parker: The Spectacular Spider-Man, Amazing Fantasy / Coming Home','0:301-310','A trip through time, and a last, quiet goodbye.','#310 is the ending. By the writer of Life Story.']],
'marvel-venom':[
 ['','Venom, Rex / The Abyss','0:1-15','','Easy to start here. #13–15 tie into War of the Realms.'],
 ['venomb','Venom, Absolute Carnage','0:16 1:1 0:17 1:2 0:18 1:3 0:19 1:4 0:20 1:5','Carnage wants everyone who ever wore a symbiote.','Read Rex / The Abyss first. The two series take turns.']],
'marvel-venom2':[
 ['','Venom, Venom Island / Venom Beyond','0:21-30','An island with bad memories, then a world where things went differently.','Read Absolute Carnage first.'],
 ['kib','Venom, King in Black','1:1 0:31 1:2 0:32 1:3 0:33 1:4 0:34 1:5 0:35','The god of the symbiotes arrives on Earth.','Read Venom Beyond first. The two series take turns, and Venom #35 is the ending.']],
'marvel-ihulk':[
 ['','Immortal Hulk, Or Is He Both? / The Green Door / Hulk in Hell','0:1-15'],
 ['ihulkb','Immortal Hulk, Abomination / Breaker of Worlds','0:16-25','The people who hunt the Hulk build something worse.','Read Hulk in Hell first. Often gruesome.'],
 ['ihulkc','Immortal Hulk, We Believe in Bruce Banner / Hulk Is Hulk','0:26-35','The Hulk goes to war with a corporation.','Read Breaker of Worlds first. Often gruesome.'],
 ['ihulkd','Immortal Hulk, The Keeper of the Door / Of Hell and Death','0:36-50','The Leader has waited a long time for this.','The end of the series. Often gruesome.']],
'marvel-thor18':[
 ['','Thor, God of Thunder Reborn / Road to War of the Realms','0:1-11','Thor Odinson is back, with more hammers than ever, and a war is coming.','Follows The Mighty Thor.'],
 ['wotr','War of the Realms','1:1 0:12 1:2-3 0:13 1:4-5 0:14 1:6 0:15-16','Malekith brings the war of the ten realms to Earth.','Read Road to War of the Realms first. Thor #12–14 run alongside it, and #15–16 are the aftermath.'],
 ['kthor','King Thor','2:1-4','At the end of time, an old king fights his last battle.','The end of the story that began in God of Thunder.']],
'marvel-ahm1':[
 ['','Miles Morales: Spider-Man, Straight Out of Brooklyn / Bring on the Bad Guys','0:1-10','','Read Spider-Man (2016) first.'],
 ['ahm1b','Miles Morales: Spider-Man, Family Business / Ultimatum','1:1-3 0:11-21','A baby sister, and an old enemy with a new army.','Absolute Carnage ties into Venom (2018).']],
'marvel-dd':[
 ['','Daredevil, Know Fear / No Devils, Only God','0:1-10','','Easy to start here. Drawn by the artist of the 2024 Ultimate Spider-Man.'],
 ['dd2','Daredevil, Through Hell / End of Hell','0:11-20','Matt has given up the mask, but Hell’s Kitchen hasn’t given up on him.','Read No Devils, Only God first.'],
 ['dd3','Daredevil, Truth/Dare / Doing Time / Lockdown','0:21-36','Daredevil answers for what he did, and someone else wears the horns.','Read End of Hell first. The story ends in Devil’s Reign.']],
'marvel-hickx':[
 ['','X-Men (Part 1)','0:1-15','','Follows House of X. #12–15 are part of the X of Swords crossover.'],
 ['hickx2','X-Men (Part 2)','0:16-21','A new team is elected, and three mutants come back from the Vault.','Read it after X of Swords.'],
 ['inferno','Inferno','1:1-4','The secrets behind Krakoa come out.','Read Hickman’s X-Men first. Continues in Immortal X-Men.']],
'marvel-im20':[
 ['','Iron Man, Books of Korvac','0:1-19'],
 ['im20b','Iron Man, Source Control','0:20-25','Tony tries to live with less, and to buy back what could hurt people.','Read Books of Korvac first.']],
'marvel-ahm2':[
 ['','Miles Morales: Spider-Man, The Clone Saga / All Eyes on Me','0:22-32'],
 ['ahm2b','Miles Morales: Spider-Man, Beyond / Empire of the Spider','0:33-36 1:1 2:81 0:37-42','A corporation claims the name Spider-Man, and a door opens to a world ruled by one.','Read The Clone Saga first. The end of Ahmed’s run.']],
'marvel-mk21':[
 ['','Moon Knight, The Midnight Mission / Too Tough to Die','0:1-12'],
 ['mk21b','Moon Knight, Halfway to Sanity / Road to Ruin','0:13-24','The Midnight Mission makes friends, and more enemies.','Read Too Tough to Die first.'],
 ['mk21c','Moon Knight, The Last Days of Moon Knight','0:25-30','A rival with a familiar name builds something under the city.','The end of the series.']],
'marvel-immx':[
 ['','Immortal X-Men (Part 1)','0:1-10','','Read Hickman’s X-Men first, up to Inferno. #5–7 run alongside A.X.E.: Judgment Day. Leads straight into Sins of Sinister.'],
 ['immx2','Immortal X-Men (Part 2)','0:11-18','The Quiet Council deals with what Sinister did, and then with the end of Krakoa.','Read Sins of Sinister first. The story ends in Fall of the House of X.']],
'marvel-xred':[
 ['','X-Men Red (Part 1)','0:1-10','','Read alongside Immortal X-Men. #5–7 run alongside A.X.E.: Judgment Day.'],
 ['xred2','X-Men Red (Part 2)','0:11-18','Mars goes to war with itself.','Read Sins of Sinister first.']],
'marvel-ff22':[
 ['','Fantastic Four, Whatever Happened to the Fantastic Four? / Four Stories About Hope','0:1-11','','Easy to start here.'],
 ['ff22c','Fantastic Four, The Impossible Is Probable / Fortune Favors the Fantastic','0:12-28','More strange science, one clever problem at a time.','Mostly complete stories in one or two issues. #28 leads straight into One World Under Doom.']],
'marvel-ithor':[
 ['','The Immortal Thor, All Weather Turns to Storm / All Trials Are One','0:1-10'],
 ['ithorb','The Immortal Thor, The End of All Songs / Death of the Immortal Thor','0:11-25','The oldest gods have not finished with Thor.','Read All Trials Are One first.']],
'marvel-bx3':[
 ['','Ultimate Black Panther, Darkness and Light','0:13-18','','Read Gods and Kings first.'],
 ['bx4','Ultimate Black Panther, Destiny and Destruction','0:19-24','T’Challa faces the power behind vibranium.','Read Darkness and Light first. The end of the series. Read before Endgame, even though #24 came out just after Endgame #1.']],
'dc-gc':[
 ['','Gotham Central, In the Line of Duty / Motive / Half a Life','0:1-11','','Easy to start here, no other reading needed.'],
 ['gcb','Gotham Central, Soft Targets / Unresolved','0:12-22','A sniper at Christmas, and an old case that ruined a detective.','Read Half a Life first. Soft Targets is #12–15 and Unresolved is #19–22.'],
 ['gcc','Gotham Central, Corrigan / On the Freak Beat / Keystone Kops','0:23-32','Evidence disappears, and the detectives look at one of their own.','Read Unresolved first.'],
 ['gcd','Gotham Central, Dead Robin','0:33-36','A boy in a Robin costume is found dead in an alley.','Read Keystone Kops first. The last four issues are next to Infinite Crisis.']],
'dc-ic':[
 ['omac','Countdown to Infinite Crisis and The OMAC Project','0:1 1:1-3 2:219 3:829 4:642 5:219 1:4-6','A murder, a spy satellite, and a choice that divides Superman, Batman and Wonder Woman.','The one lead-in not to miss. Superman #219 to Wonder Woman #219 are the story Sacrifice, which goes between The OMAC Project #3 and #4.'],
 ['vu','Villains United','6:1-6','Almost every villain joins one society. Six of them refuse.','Leads into Secret Six.'],
 ['dov','Day of Vengeance','3:826 4:639 2:216 7:1-6','The Spectre sets out to destroy all magic, and a handful of misfits try to stop him.','Action Comics #826, Adventures of Superman #639 and Superman #216 are the prologue.'],
 ['rtw','Rann-Thanagar War','8:1-6','Two planets go to war, and Earth’s space heroes are caught in the middle.','The lead-in set mostly in space.'],
 ['jlacc','JLA, Crisis of Conscience','9:115-119','The League’s old secret comes out.','Read Identity Crisis first.'],
 ['','Infinite Crisis','10:1-7 11:1 12:1 13:1 14:1 15:1','','Read The OMAC Project first; the other lead-ins above feed into it too. You can pause after #3 for Gotham Central, Sunday Bloody Sunday / Corrigan II. The specials can be read between #5 and #7, or after.']],
'dc-tk':[
 ['','Batman, I Am Gotham / Night of the Monster Men','0:1 1:1-8','','Readers are split on this run. #7–8 are part of a crossover.'],
 ['tk2','Batman, I Am Suicide / I Am Bane','1:9-15 2:1 1:16-20,23-24','Batman breaks into the prison of a man who won’t forgive it.','Read I Am Gotham first. The Button goes between #20 and #23.']],
'dc-sprc':[
 ['','Superman, Black Dawn / Breaking Point','0:20-32'],
 ['sprd','Superman, Imperius Lex / Bizarroverse','0:33-45','Lex Luthor is wanted on Apokolips, and the Kents meet their opposites.','The end of the run.']],
'dc-tkd':[
 ['','Batman, Cold Days / The Tyrant Wing','0:51-60'],
 ['tkd2','Batman, Knightmares / The Fall and the Fallen','0:61-74','Batman can’t trust what he sees, and his father is no help.','Read The Tyrant Wing first. #64–65 cross over with The Flash.'],
 ['tkd3','Batman, City of Bane','0:75-85','Gotham belongs to Bane.','The long finale of King’s run. Batman/Catwoman is its epilogue.']],
'dc-fwd':[
 ['','The Flash, Reckoning of the Forces / Force Quest','0:52-63','Barry finds out that speed isn’t the only force there is.','Read Flash War first.'],
 ['fwe','The Flash, The Greatest Trick of All / Year One','0:64-75','The Trickster smiles, and Barry looks back at his first days.','#64–65 cross over with Batman. Year One is #70–75, and works on its own.'],
 ['fwf','The Flash, Death and the Speed Force / Rogues’ Reign','0:76-88','Something hunts everyone who runs, and the Rogues take over the city.','Read Year One first.'],
 ['fwg','The Flash, The Flash Age / Finish Line','0:750-762','Barry’s greatest enemy returns for the end of the run.','The numbering jumps from #88 to #750. Finish Line is #756–762.']],
'dc-if':[
 ['','Infinite Frontier','0:0-6'],
 ['jli','Justice League Incarnate','1:1-5','A League from many Earths chases an enemy across them.','Read Infinite Frontier first. Leads into Dark Crisis.']],
'dc-wf':[
 ['','Batman/Superman: World’s Finest, The Devil Nezha / Strange Visitor','0:1-11'],
 ['wf2','Batman/Superman: World’s Finest, Elementary / Heir to the Kingdom','0:12-24','A murder mystery among the elemental heroes, then a visit to the world of Kingdom Come.','Heir to the Kingdom is #20–24.']],
'dc-wfb':[
 ['','Batman/Superman: World’s Finest, Impossible / Shadow Fall / 20,000 Leagues','0:25-37'],
 ['wfc','Batman/Superman: World’s Finest, We Are Yesterday / Bizarro World Tour / The Merger','0:38-50','Time travel, a world where everything is backwards, and a strange fusion.','#38–39 cross over with Justice League Unlimited #6–8.'],
 ['wfd','Batman/Superman: World’s Finest, Warlords / Extinction Event','0:51-58','The two heroes and their friends against ever bigger threats.','']],
'dc-noc':[
 ['','Detective Comics, Gotham Nocturne: Overture / Act I','0:1062-1070'],
 ['noc2','Detective Comics, Gotham Nocturne: Act II / Intermezzo','0:1071-1080','Batman has lost the city, and perhaps himself.','Read Act I first.'],
 ['noc3','Detective Comics, Gotham Nocturne: Act III','0:1081-1089','Batman comes back to take Gotham from the Orghams.','The ending, so read Act II first.']]};
// One story, or two or three that belong together: only the title changes.
const NAME={'marvel-siege':'Siege (2015)','marvel-oml':'Old Man Logan (2015)','marvel-ph15':'Planet Hulk (2015)',
'marvel-mksm':'Marvel Knights Spider-Man, Down Among the Dead Men / Venomous / The Last Stand',
'marvel-ddbru':'Daredevil, The Devil in Cell Block D / The Devil Takes a Ride','marvel-ddbru2':'Daredevil, To the Devil, His Due / Without Fear','marvel-ddbru3':'Daredevil, Cruel and Unusual / Lady Bullseye / Return of the King','marvel-bna2':'New Avengers, The Trust / Secret Invasion',
'marvel-ults':'Ultimate Comics: The Ultimates, The Republic Is Burning / Two Cities, Two Worlds','marvel-ults2':'Ultimate Comics: The Ultimates, United We Stand / Reconstruction','marvel-ults3':'Ultimate Comics: The Ultimates, Disassembled',
'marvel-rem1':'Captain America, Castaway in Dimension Z','marvel-cap':'Captain America, Loose Nuke / The Iron Nail / The Tomorrow Soldier','marvel-thor':'Thor: God of Thunder, The God Butcher / Godbomb','marvel-thor12':'Thor: God of Thunder, The Accursed / The Last Days of Midgard','marvel-anxm':'All-New X-Men, Yesterday’s X-Men / Here to Stay / Out of Their Depth',
'marvel-miles2':'Miles Morales: Ultimate Spider-Man, Divided We Fall / Venom War / Spider-Man No More','marvel-av1b':'Avengers, Infinity','marvel-av3':'Avengers, Time Runs Out',
'marvel-s99a':'Spider-Man 2099, Out of Time / Spider-Verse','marvel-thor14':'Thor, The Goddess of Thunder / Who Holds the Hammer?','marvel-whisper':'New Avengers, Everything Is New / Standoff / Civil War II','marvel-ewu1':'Ultimates, Start with the Impossible / Civil War II','marvel-ewu2':'Ultimates 2, Troubleshooters / Eternity War','marvel-mk':'Moon Knight, Lunatic / Reincarnations / Birth and Death',
'marvel-infam':'Infamous Iron Man, Infamous / The Absolution of Doom','marvel-bbolt':'Black Bolt, Hard Time / Home Free','marvel-gotg':'Guardians of the Galaxy, Then It’s Us / Here We Make Our Stand / We’re Super Heroes','marvel-etern':'Eternals, Only Death Is Eternal / Hail Thanos',
'marvel-witch':'Scarlet Witch, The Last Door / Magnum Opus','marvel-ff22b':'Fantastic Four, Our World Under Doom','marvel-us1':'Ultimate Spider-Man, Married with Children','marvel-us2':'Ultimate Spider-Man, The Paper','marvel-us3':'Ultimate Spider-Man, Family Business','marvel-us4':'Ultimate Spider-Man, One Last Day','marvel-bx1':'Ultimate Black Panther, Peace and War','marvel-bx2':'Ultimate Black Panther, Gods and Kings',
'marvel-ux1':'Ultimate X-Men, Fears and Hates','marvel-ux2':'Ultimate X-Men, Children of the Atom','marvel-ux3':'Ultimate X-Men, The Realm of the Mind','marvel-ul1':'The Ultimates, Fix the World','marvel-ul2':'The Ultimates, All Power to the People','marvel-ul3':'The Ultimates, Rescue Mission','marvel-w1':'Ultimate Wolverine, The Winter Soldier / Logan','marvel-w2':'Ultimate Wolverine, The Maker’s Mark',
'dc-gc37':'Gotham Central, Sunday Bloody Sunday / Corrigan II','dc-bg':'Booster Gold, 52 Pick-Up / Blue and Gold','dc-gm2':'Batman and Robin, Batman Reborn / Batman vs. Robin','dc-jl1':'Justice League, Origin / The Villain’s Journey','dc-bnr':'Batman and Robin, Born to Kill / Pearl','dc-bnrb':'Batman and Robin, Death of the Family','dc-bnrc':'Batman and Robin, Requiem for Damian / The Big Burn','dc-bnrd':'Batman and Robin, The Hunt for Robin / Robin Rises'};
module.exports={SPLIT,NAME};
