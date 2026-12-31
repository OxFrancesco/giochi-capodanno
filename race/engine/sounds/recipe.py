"""Which recordings the game uses and what is cut from them. `make.py` reads this.

SOUNDS: number: (name, group, [takes], [other candidates]). A take is (file, start, seconds, settings). When a sound has several takes the
mixer picks a different one each time. Settings: hp and lp cut lows and highs (hertz), fi and fo fade in and out (seconds), sp plays it
faster or slower, even takes the pulse out of a noise, then joins more pieces to it, join is how long they blend, under lays a loop of another recording below it (file, start, seconds, decibels), loop makes a seamless loop with a crossfade of that many seconds, rate is the sample rate in the pack, raw stores it without compression, lv is loudness
in decibels against the others, dip lowers 2 to 5 kHz by that many decibels.
ENGINES: name: [(number, file, start, seconds, pitch guide)]. Each one becomes a loop with one steady pitch."""

W='oga/falling/'; M='oga/metalwood/'; S1='oga/sfx1/'; S2='oga/sfx2/'; WA='oga/water/'; UI='oga/iface/Audio/'

ENGINES = {
    'scooter': [(1,'fs/277266',26.3,3.0,[(0,50)]),(2,'fs/277266',19.2,3.2,[(0,69)]),(3,'fs/277266',24.2,1.7,[(0,77),(1.7,78)])],
    'roadster': [(4,'fs/388080',3,4,[(0,27)]),(5,'fs/388080',11.8,2.4,[(0,36),(2.4,43)]),(6,'fs/388080',16,2.2,[(0,54),(2.2,57)])],
    'dirtbike': [(7,'fs/450032',2,4,[(0,26)]),(8,'fs/148868',5.1,1.8,[(0,56),(1.2,60),(1.8,72)]),(9,'fs/148868',7.6,1.2,[(0,88),(.4,100),(1,101)])],
}

SOUNDS = {
  # loops
  10:('skid','drift',[('bsb/2371',4.55,1.6,dict(loop=.35,hp=250,dip=3))],[('fs/71740',3.1,2.4,dict(loop=.4,hp=250,dip=3)),('bsb/2370',.15,1.55,dict(loop=.35,hp=250,dip=3))]),
  11:('gravel','ground',[('bsb/1285',1.2,5.0,dict(loop=.4,hp=150,dip=3,rate=32000,len=2.2))],[('fs/341069',1,5,dict(loop=.4,rate=22050,len=2.2)),('fs/487828',1,3.5,dict(loop=.4,rate=22050,len=2.2))]),
  12:('grass','ground',[('bsb/0855',2.78,1.5,dict(loop=.4,hp=200,dip=4,rate=32000))],[('bsb/1844',.56,.78,dict(loop=.2,hp=200,dip=4,rate=32000)),('bsb/1843',.92,.52,dict(loop=.15,hp=200,dip=4,rate=32000))]),
  13:('snow','ground',[('fs/612665',2,6,dict(loop=.4,hp=120,rate=32000,len=2.2))],[('bsb/1284',9,5,dict(loop=.4,hp=120,lp=1800,rate=22050,len=2.2)),('fs/655958',1.95,2.3,dict(loop=.4,lp=2500,rate=22050))]),
  14:('ice','ground',[('fs/655958',1.95,2.3,dict(loop=.4,hp=300,dip=3,rate=32000))],[('fs/593623',1.7,.95,dict(loop=.25,hp=300,dip=3,rate=32000)),('fs/593623',3.35,.7,dict(loop=.2,hp=300,dip=3,rate=32000))]),
  15:('wind','boost',[('bsb/0152',10,8,dict(loop=.6,hp=120,lp=2600,rate=22050,len=3))],[('bsb/0153',22,7,dict(loop=.6,hp=120,lp=1700,rate=16000,len=5)),('bsb/0154',10,8,dict(loop=.6,hp=120,lp=2600,rate=22050,len=3))]),
  16:('flame','boost',[('bsb/0930',12,6,dict(loop=.4,hp=60,rate=22050,len=2.2))],[('bsb/1344',2,6,dict(loop=.4,hp=60,rate=22050,len=2.2)),('bsb/1341',1.7,6,dict(loop=.5,hp=60,lp=3000,rate=16000,len=4))]),
  17:('sparks','drift',[('bsb/0230',.2,1.5,dict(loop=.35,hp=900,dip=4,rate=32000))],[('fs/396240',1.7,2.4,dict(loop=.35,hp=900,dip=4,rate=32000,len=1.6)),('fs/587173',.4,1.6,dict(loop=.35,hp=900,dip=4,rate=32000))]),
  18:('well','launcher',[('bsb/2437',2,6,dict(loop=.5,rate=16000,lp=900,len=2.5))],[('bsb/0064',2,6,dict(loop=.5,rate=16000,lp=900,len=2.5)),('fs/733736',1,4,dict(loop=.5,rate=16000,lp=900,len=2.5))]),
  # drift and boost
  20:('squeal','drift',[('bsb/2368',.10,.62,dict(fo=.3,hp=300,dip=3)),('bsb/2369',.08,.6,dict(fo=.3,hp=300,dip=3))],[('fs/76805',2.9,.7,dict(fo=.3,hp=300)),('bsb/2371',2.06,.5,dict(fo=.2,hp=300,dip=3))]),
  21:('hop','drift',[('bsb/1797',.12,.34,dict(fi=.02,fo=.12)),('bsb/1799',.1,.34,dict(fi=.02,fo=.12))],[(S1+'spring_07.ogg',0,.4,dict(fo=.15)),('bsb/1802',.03,.3,dict(fo=.12))]),
  22:('whoosh small','boost',[('bsb/1795',.1,.7,dict(fi=.03,fo=.25))],[('bsb/1800',.12,.7,dict(fi=.03,fo=.25)),('bsb/1798',.08,.4,dict(fo=.2))]),
  23:('whoosh big','boost',[('bsb/1796',.08,.85,dict(fi=.03,fo=.3))],[('bsb/1801',.12,.65,dict(fi=.03,fo=.25)),('bsb/1796',.08,.85,dict(fi=.03,fo=.3,sp=.7))]),
  24:('fire burst','boost',[('fs/637533',0,.95,dict(fo=.35))],[('bsb/1340',.02,.9,dict(fo=.4)),('bsb/1341',.02,.9,dict(fo=.4))]),
  25:('accent','drift',[('bsb/1688',.03,.8,dict(fo=.55,dip=2,raw=1,rate=32000))],[('bsb/1335',.02,.5,dict(fo=.3,dip=5,raw=1,rate=32000)),('bsb/1687',.03,1.1,dict(fo=.7,dip=3))]),
  # hits
  30:('landing','impacts',[(S2+'sfx100v2_wood_hit_01.ogg',.02,.3,dict(fo=.1)),(W+'bfh1_wood_hit_02.ogg',0,.3,dict(fo=.1))],[('bsb/1839',.85,.4,dict(fo=.15)),(S1+'slam_02.ogg',.02,.4,dict(fo=.15))]),
  31:('rail','impacts',[(W+'bfh1_metal_hit_05.ogg',0,.32,dict(fo=.1,dip=2)),(W+'bfh1_metal_hit_02.ogg',0,.45,dict(fo=.15,dip=3)),(S2+'sfx100v2_metal_hit_01.ogg',.01,.5,dict(fo=.2,dip=3))],[(M+'metal_slam_01.ogg',.04,.5,dict(fo=.2)),(W+'bfh1_metal_hit_04.ogg',0,.4,dict(fo=.15,dip=3))]),
  32:('wood','impacts',[(W+'bfh1_wood_hit_03.ogg',0,.35,dict(fo=.1)),(M+'wood_hit_08.ogg',.01,.35,dict(fo=.12)),(M+'wood_slam_04.ogg',.04,.4,dict(fo=.12))],[(M+'wood_hit_07.ogg',.01,.3,dict(fo=.1)),(M+'wood_slam_02.ogg',0,.45,dict(fo=.15,dip=3))]),
  33:('stone','impacts',[(W+'bfh1_hit_02.ogg',.01,.5,dict(fo=.2)),(W+'bfh1_hit_06.ogg',0,.4,dict(fo=.15))],[(W+'bfh1_rock_falling_01.ogg',.01,.7,dict(fo=.3,dip=3)),(W+'bfh1_rock_breaking_01.ogg',.01,.8,dict(fo=.3,dip=3))]),
  34:('kart','impacts',[(S1+'slam_02.ogg',.02,.4,dict(fo=.15)),(S1+'slam_03.ogg',.02,.45,dict(fo=.15)),(S2+'sfx100v2_hit_01.ogg',.01,.35,dict(fo=.12))],[(S1+'hit_04.ogg',.06,.35,dict(fo=.12)),(W+'bfh1_hit_07.ogg',.01,.4,dict(fo=.12))]),
  35:('splash','items',[('bsb/1521',.1,1.7,dict(fo=.6,dip=2))],[('bsb/1519',.12,1.4,dict(fo=.5)),(WA+'splash_04.ogg',.01,.9,dict(fo=.3))]),
  36:('small splash','items',[(WA+'splash_04.ogg',.01,.9,dict(fo=.3)),('bsb/1529',.06,.8,dict(fo=.3))],[(WA+'splash_11.ogg',.01,.9,dict(fo=.3,dip=3)),(WA+'splash_10.ogg',0,.3,dict(fo=.1))]),
  # items
  40:('box','items',[('bsb/2123',.02,.45,dict(fo=.2,dip=5)),('bsb/2125',.02,.45,dict(fo=.2,dip=5))],[(W+'bfh1_glass_hit_01.ogg',0,.3,dict(fo=.1,dip=4)),('bsb/1336',.02,.5,dict(fo=.2,dip=5))]),
  41:('roll','items',[(UI+'tick_002.ogg',0,.1,dict())],[(UI+'switch_002.ogg',0,.15,dict()),(UI+'click_003.ogg',0,.1,dict())]),
  42:('got','items',[('bsb/1335',.02,.5,dict(fo=.3,dip=4,raw=1,rate=32000))],[(UI+'confirmation_002.ogg',0,.6,dict(raw=1,rate=32000)),('bsb/1689',.01,.9,dict(fo=.5,dip=2))]),
  43:('can','items',[('bsb/0116',.08,.6,dict(fo=.15,dip=3))],[('bsb/1931',.12,.6,dict(fo=.2,dip=3)),('bsb/0811',.04,.7,dict(fo=.3,dip=3))]),
  44:('fizz','items',[('bsb/0230',.1,1.6,dict(fi=.02,fo=.9,hp=400,dip=4,rate=32000))],[('bsb/0117',.76,1.3,dict(fo=.6,dip=3,rate=32000)),('fs/587173',.22,1.4,dict(fo=.7,dip=4,rate=32000))]),
  45:('cork','items',[('bsb/0648',.22,.4,dict(fo=.15)),('bsb/0211',1.38,.4,dict(fo=.15))],[('fs/392624',0,.6,dict(fo=.2)),('fs/818930',0,.9,dict(fo=.3))]),
  46:('rocket','items',[('fs/587173',.2,1.7,dict(fo=.8,hp=100,dip=4,rate=32000))],[('bsb/1801',.12,.65,dict(fo=.3)),('fs/637533',0,.95,dict(fo=.35))]),
  47:('bang','items',[('bsb/2672',1.2,1.5,dict(fo=.8,rate=32000))],[('fs/448002',.13,1.5,dict(fo=.7)),('bsb/1139',.02,1.2,dict(fo=.5))]),
  48:('bubble','items',[(WA+'bubble_01.ogg',.04,.55,dict(fo=.15))],[(WA+'bubble_02.ogg',.03,.35,dict(fo=.1)),(WA+'loop_bubbles_1.ogg',.1,.6,dict(fo=.2))]),
  49:('pop','items',[('bsb/1074',.18,.2,dict(fo=.08)),('bsb/1074',1.5,.2,dict(fo=.08)),('bsb/1074',2.82,.2,dict(fo=.08))],[('bsb/0462',.34,.25,dict(fo=.1,dip=3)),(S1+'plop_01.ogg',0,.25,dict(fo=.1))]),
  50:('thunder','items',[('fs/188767',.05,2.4,dict(fo=1.2,rate=22050))],[(S2+'sfx100v2_thunder_01.ogg',.75,2.4,dict(fo=1.2,rate=16000)),('bsb/2672',1.2,1.5,dict(fo=.8))]),
  51:('shock','items',[('bsb/0134',4.05,.5,dict(fo=.15,dip=3))],[('bsb/0134',.8,.3,dict(fo=.1,dip=3)),('fs/396240',.14,.6,dict(fo=.2,dip=3))]),
  52:('warning','items',[('bsb/0974',.22,.5,dict(fo=.25))],[('bsb/1042',.16,.5,dict(fo=.2,dip=3)),('bsb/0028',.06,.5,dict(fo=.2))]),
  # launchers and tiles
  55:('winding up','launcher',[('fs/660765',.08,1.45,dict(fo=.1,dip=4,rate=32000))],[('bsb/1824',.9,1.1,dict(fo=.1)),('bsb/0795',1.2,.9,dict(fo=.1))]),
  56:('shot','launcher',[('fs/702245',.04,1.3,dict(fo=.6,rate=32000))],[('fs/675612',0,1.6,dict(fo=.7)),('fs/448002',.13,1.5,dict(fo=.7))]),
  57:('tile','launcher',[(M+'wood_slam_02.ogg',0,.45,dict(fo=.15,dip=3)),(M+'wood_slam_03.ogg',.01,.38,dict(fo=.12,dip=3))],[(W+'bfh1_hit_06.ogg',0,.4,dict(fo=.15)),(S2+'sfx100v2_stones_01.ogg',.01,.4,dict(fo=.15,dip=4))]),
  # the race
  60:('light','race',[(UI+'bong_001.ogg',0,.5,dict())],[('bsb/2703',.03,.6,dict(fo=.3,dip=5)),(S1+'bell_01.ogg',.01,.6,dict(fo=.3,dip=4))]),
  61:('go','race',[('fs/131930',.36,1.2,dict(fo=.35,dip=2,rate=32000))],[('bsb/1927',.01,1.1,dict(fo=.5,dip=5,rate=32000)),('fs/68999',0,1.2,dict(fo=.4,dip=2))]),
  62:('lap bell','race',[('bsb/1926',.03,1.5,dict(fo=.7,dip=5))],[('bsb/1927',.01,1.2,dict(fo=.6,dip=5)),('bsb/2708',.04,1.3,dict(fo=.7,dip=5))]),
  63:('cheer','race',[('fs/848423',.3,3.7,dict(fi=.08,fo=1.0,rate=22050,dip=2))],[('fs/340963',.3,2.6,dict(fo=.8,rate=22050)),('fs/830415',0,3,dict(fo=1,rate=22050))]),
  64:('crowd','race',[('fs/830415',0,4.4,dict(fi=.05,fo=1.8,rate=22050,dip=2))],[('bsb/0021',1,5,dict(fi=.2,fo=2,rate=22050,dip=2)),('bsb/0020',1,5,dict(fi=.2,fo=2,rate=22050,dip=2))]),
  65:('won','race',[('arch/kart/You Win !! Impressive !!.mp3',0,4.4,dict(fo=.3,rate=24000))],[('fs/855457',0,4.8,dict(fo=.5)),('oga/jingles/OGG/jingles_STEEL/jingles_STEEL02.ogg',0,1.4,dict())]),
  66:('arrived','race',[('arch/kart/You lose... Thanks for participating !!.mp3',0,4.0,dict(fo=.3,rate=16000))],[('oga/jingles/OGG/jingles_STEEL/jingles_STEEL03.ogg',0,1.4,dict()),('oga/jingles/OGG/jingles_HIT/jingles_HIT15.ogg',0,1.2,dict())]),
  67:('last lap','race',[('oga/jingles/OGG/jingles_STEEL/jingles_STEEL07.ogg',0,1.6,dict(rate=32000))],[('oga/jingles/OGG/jingles_STEEL/jingles_STEEL14.ogg',0,1.4,dict()),('fs/855458',.3,2.9,dict(fo=.4))]),
  # menus
  70:('tap','menus',[(UI+'click_002.ogg',0,.1,dict(lv=-6,raw=1))],[(UI+'select_002.ogg',0,.15,dict(lv=-6,raw=1)),(UI+'tick_001.ogg',0,.1,dict(lv=-6,raw=1))]),
  71:('back','menus',[(UI+'back_002.ogg',0,.2,dict(lv=-6,raw=1))],[(UI+'close_002.ogg',0,.25,dict(lv=-6,raw=1)),(UI+'back_001.ogg',0,.2,dict(lv=-6,raw=1))]),
  72:('toggle','menus',[(UI+'toggle_002.ogg',0,.2,dict(lv=-6,raw=1))],[(UI+'switch_004.ogg',0,.2,dict(lv=-6,raw=1)),(UI+'toggle_004.ogg',0,.2,dict(lv=-6,raw=1))]),
  73:('ready','menus',[(UI+'confirmation_001.ogg',0,.6,dict(lv=-4,raw=1))],[(UI+'confirmation_003.ogg',0,.6,dict(lv=-4,raw=1)),(UI+'maximize_003.ogg',0,.5,dict(lv=-4,raw=1))]),
  74:('join','menus',[(UI+'open_002.ogg',0,.4,dict(lv=-4,raw=1))],[(UI+'maximize_006.ogg',0,.4,dict(lv=-4,raw=1)),(UI+'pluck_001.ogg',0,.4,dict(lv=-4,raw=1))]),
}

# What is in the game. The letters are those of the audition page and never change their meaning: A is the first take above, B and C the other
# candidates, D and E what came later. Everything not named here is A.
MORE = {
  15:[('bsb/0153',22,9,dict(loop=.6,hp=120,lp=1700,rate=16000,len=5,even=1))],
  16:[('bsb/1341',1.7,8,dict(loop=.6,hp=60,lp=3000,rate=16000,len=4,even=1))],
  10:[('fs/612665',7,4.8,dict(loop=.4,hp=140,lp=2600,sp=.85,rate=22050,len=3.2,under=('bsb/2370',.15,1.55,-7))),
      ('bsb/2368',.12,1.5,dict(loop=.5,hp=220,lp=2200,dip=3,rate=22050,even=1,then=[('bsb/2369',.12,1.7),('bsb/2370',.1,1.6),('bsb/2371',4.5,1.7)]))],
  12:[('fs/347557',7.6,5,dict(loop=.4,hp=250,lp=5000,dip=3,rate=22050,len=3)),('fs/347557',5,9,dict(loop=.6,hp=250,lp=3800,dip=3,rate=22050,len=4,even=1))],
  13:[('fs/612665',.5,11,dict(loop=.6,hp=120,lp=3500,rate=22050,len=4,even=1))],
  14:[('fs/612665',2,7,dict(loop=.4,hp=500,lp=4500,sp=1.25,dip=3,rate=22050,len=3)),('fs/612665',.5,11,dict(loop=.6,hp=500,lp=4500,sp=1.25,dip=3,rate=22050,len=4,even=1))],
  17:[('fs/593601',4.2,5,dict(loop=.4,hp=700,lp=6000,dip=3,rate=22050,len=2.6)),('fs/593601',4.2,8,dict(loop=.6,hp=600,lp=6500,dip=3,rate=22050,len=3,even=1))],
  31:[('fs/329963',.01,.6,dict(fo=.3))],
  47:[('fs/458398',0,.4,dict(fo=.2,dip=2))],
  51:[('fs/403252',.79,.24,dict(fo=.06,lp=6000,dip=3)),('fs/403252',.79,.24,dict(fo=.09,lp=6000,dip=3,then=[('fs/403252',2.27,.2),('fs/403252',.86,.14)],join=.025))],
  56:[('fs/26349',.07,.5,dict(fo=.2))],
  57:[('fs/692828',0,.3,dict(fo=.12))],
  18:[('fs/396293',7.5,6,dict(loop=.8,hp=120,rate=16000,len=4))],
}
SOUNDS[37]=('bonk','impacts',[('fs/607215',0,.45,dict(fo=.2))],[('fs/533093',0,.35,dict(fo=.15)),('fs/692828',0,.35,dict(fo=.15))])
CHOSEN = {10:'E',12:'E',13:'D',14:'E',15:'D',16:'D',17:'E',18:'D',20:'B',21:'B',22:'B',23:'B',25:'B',31:'D',32:'B',34:'B',35:'C',36:'C',41:'B',42:'B',44:'B',46:'C',47:'D',50:'B',51:'E',56:'D',57:'D',61:'B',62:'C',63:'C',67:'B'}
