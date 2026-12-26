// ZE world content catalog v1.0 — data-driven content for the six launch regions.
const regionDefs = [
  ["meadowvale","Meadowvale","السهول الخضراء",1,20,"🌿","Green Slime, Meadow Wolf, Wild Boar, Thorn Beetle, Sprout Sprite","Slime Monarch"],
  ["whisperwood","Whisperwood","غابة الهمس",21,40,"🌲","Moss Wolf, Poison Slime, Thorn Stalker, Ancient Beetle, Wisp","Ancient Treant"],
  ["embercrest","Embercrest","قمم الجمر",41,60,"🌋","Cinder Slime, Ash Hound, Flame Sprite, Basalt Golem, Ember Drake","Molten Colossus"],
  ["frostvale","Frostvale","وادي الصقيع",61,80,"❄️","Frost Wolf, Ice Slime, Snow Golem, Glacier Wisp, White Stag","Frost Warden"],
  ["duskmoor","Duskmoor","مستنقع الغسق",81,100,"☠️","Bog Lurker, Shade Slime, Mire Serpent, Hollow Knight, Night Moth","Mire Oracle"],
  ["skyreach","Skyreach","الجزر السماوية",101,120,"☁️","Cloud Sprite, Aether Slime, Storm Roc, Celestial Golem, Astral Wisp","Astral Sentinel"],
];
export const REGIONS = regionDefs.map(([id,name,ar,minLevel,maxLevel,icon,monsterList,boss]) => ({
  id,name,ar,minLevel,maxLevel,icon,
  description: `منطقة ${ar} للمستويات ${minLevel}–${maxLevel}. استكشفها واجمع مواردها وواجه حارسها الرئيسي.`,
  monsters: monsterList.split(", ").map((m,i)=>({id:`${id}_mob_${i+1}`,name:m,level:minLevel+Math.round((maxLevel-minLevel)*i/5),type:["Normal","Fast","Elite","Magic","Rare"][i],xp:25+minLevel*2+i*12,drop:`${id}_material_${i+1}`})),
  boss:{id:`${id}_boss`,name:boss,level:Math.max(50,minLevel+10),recommendedParty:4,recommendedLevel:50,roleHint:"فريق من أربعة لاعبين بتوزيع أدوار متكامل"}
}));

const classes = ["wizard","guardian","ninja","samurai"];
const classNames = {wizard:"الساحر",guardian:"الحارس",ninja:"النينجا",samurai:"الساموراي"};
const rarityByTier = ["Common","Uncommon","Rare","Epic","Legendary","Mythic"];
const materialNames = [
  ["slime_gel","جل السلايم","Slime Gel"],["green_herb","العشبة الخضراء","Green Herb"],["iron_ore","خام الحديد","Iron Ore"],
  ["whisper_bark","لحاء الهمس","Whisper Bark"],["venom_crystal","كريستال السم","Venom Crystal"],["ancient_seed","بذرة عتيقة","Ancient Seed"],
  ["ember_stone","حجر الجمر","Ember Stone"],["fire_crystal","كريستال النار","Fire Crystal"],["magma_core","نواة الصهارة","Magma Core"],
  ["frost_shard","شظية الصقيع","Frost Shard"],["glacier_ore","خام الجليد","Glacier Ore"],["snow_essence","جوهر الثلج","Snow Essence"],
  ["shadow_moss","طحلب الظل","Shadow Moss"],["dark_core","النواة المظلمة","Dark Core"],["mire_pearl","لؤلؤة المستنقع","Mire Pearl"],
  ["sky_feather","ريشة سماوية","Sky Feather"],["aether_crystal","كريستال الأثير","Aether Crystal"],["star_fragment","شظية نجم","Star Fragment"],
  ["beast_hide","جلد الوحش","Beast Hide"],["hardwood","خشب صلب","Hardwood"],["mana_dust","غبار المانا","Mana Dust"],
  ["moonstone","حجر القمر","Moonstone"],["rune_fragment","جزء رون","Rune Fragment"],["ancient_coin","عملة أثرية","Ancient Coin"]
];
const items = [];
const addItem = (id,name,ar,category,rarity,level,price,stats={},description="") => items.push({id,name,ar,category,rarity,level,price,stats,description:description||`${ar} من محتويات عالم ZE.`});
materialNames.forEach(([id,ar,name],i)=>addItem(id,name,ar,"material",i<3?"Common":i<9?"Uncommon":i<15?"Rare":i<18?"Epic":"Common",1+(i%6)*20,8+(i%6)*12,{},`مادة تجمع من ${REGIONS[Math.min(5,Math.floor(i/4))].ar} وتستخدم في الصناعة والتجارة.`));
const weaponBase = {wizard:["Arcane Staff","عصا أركانية",{power:12}],guardian:["Aegis Sword","سيف إيجيس",{power:10,protection:7}],ninja:["Silent Daggers","خناجر الصمت",{power:11,agility:7}],samurai:["Wayfarer Katana","كاتانا الرحالة",{power:13,agility:3}]};
const tierLabels = [["Apprentice","المبتدئ"],["Veteran","المخضرم"],["Emberforged","المصهور"],["Glacial","الجليدي"],["Duskbound","رباط الغسق"],["Astral","النجمي"]];
for(let t=0;t<6;t++) for(const cls of classes){
  const [base,ar,baseStats]=weaponBase[cls]; const [tier,tierAr]=tierLabels[t];
  const scale=t*12; addItem(`weapon_${cls}_${t+1}`,`${tier} ${base}`,`${base} ${tierAr}`,"weapon",rarityByTier[t],t*20+1,80+t*140,{power:baseStats.power+scale,agility:(baseStats.agility||0)+Math.floor(scale/3),protection:(baseStats.protection||0)+Math.floor(scale/4)},`سلاح خاص بفئة ${classNames[cls]}، مناسب للمنطقة ${REGIONS[t].ar}.`);
}
const armorSlots = [["helmet","خوذة","Helm",2],["chest","درع","Chestguard",6],["gloves","قفازات","Gloves",2],["boots","أحذية","Boots",3]];
for(let t=0;t<6;t++) for(const [slot,ar,en,def] of armorSlots){
  const [tier,tierAr]=tierLabels[t]; addItem(`armor_${slot}_${t+1}`,`${tier} ${en}`,`${ar} ${tierAr}`,"armor",rarityByTier[t],t*20+1,55+t*110,{protection:def+t*7,health:10+t*20},`قطعة درع قابلة للتجهيز من مجموعة ${tierAr}.`);
}
const outfitDefs = ["Royal Explorer","Forest Warden","Ember Knight","Frost Nomad","Dusk Ranger","Sky Herald","Founder Regalia","Starlight Traveler"];
outfitDefs.forEach((name,i)=>addItem(`outfit_${i+1}`,name,["زي المستكشف الملكي","زي حارس الغابة","زي فارس الجمر","زي رحالة الصقيع","زي حارس الغسق","زي رسول السماء","زي المؤسس","زي ضوء النجوم"][i],"outfit",i===6?"Mythic":rarityByTier[Math.min(5,i%6)],1+i*15,100+i*150,{},"زي تجميلي لا يغيّر توازن القتال."));
const accessories = [["ring_health","Ring of Vitality","خاتم الحيوية",{health:35}],["ring_power","Ring of Might","خاتم القوة",{power:9}],["ring_agility","Ring of Swift Wind","خاتم الريح",{agility:9}],["amulet_guard","Guardian Amulet","قلادة الحارس",{protection:12}],["moon_charm","Moon Charm","تعويذة القمر",{health:18,agility:4}],["rune_pendant","Rune Pendant","قلادة الرون",{power:7,protection:5}],["sky_medallion","Sky Medallion","وسام السماء",{health:30,agility:8}],["astral_seal","Astral Seal","ختم نجمي",{power:14,protection:10}],["forest_token","Forest Token","رمز الغابة",{health:12}],["ember_badge","Ember Badge","شارة الجمر",{power:8}],["frost_brooch","Frost Brooch","دبوس الصقيع",{protection:8}],["dusk_eye","Eye of Dusk","عين الغسق",{agility:7}]];
accessories.forEach(([id,name,ar,stats],i)=>addItem(id,name,ar,"accessory",rarityByTier[Math.min(5,Math.floor(i/2))],i*8+1,120+i*65,stats));
const potions = [["health_potion_s","Small Health Potion","جرعة صحة صغيرة",35],["health_potion_m","Health Potion","جرعة صحة",70],["health_potion_l","Greater Health Potion","جرعة صحة كبرى",130],["mana_potion_s","Small Mana Potion","جرعة مانا صغيرة",25],["mana_potion_m","Mana Potion","جرعة مانا",55],["defense_tonic","Defense Tonic","مقوي الحماية",90],["swift_elixir","Swift Elixir","إكسير السرعة",90],["resistance_draught","Resistance Draught","جرعة المقاومة",110],["revive_token","Revival Token","رمز الإحياء",250],["boss_elixir","Boss Elixir","إكسير الزعماء",300]];
potions.forEach(([id,name,ar,price],i)=>addItem(id,name,ar,"potion",i>7?"Epic":"Uncommon",1,price,{consumable:true},"عنصر استهلاكي يستخدم أثناء المغامرة."));

export const ITEMS_CATALOG = items;
export const ITEM_BY_ID = Object.fromEntries(items.map(x=>[x.id,x]));
export const SKILLS = {
 wizard:[ ["Fire Orb","كرة اللهب","ضرر ناري بعيد المدى"],["Frost Bind","قيد الصقيع","إبطاء الخصم"],["Arcane Shield","درع أركاني","حاجز حماية"],["Healing Light","نور الشفاء","استعادة صحة الحلفاء"] ],
 guardian:[ ["Shield Bash","ضربة الدرع","إيقاف قصير للخصم"],["Aegis Wall","جدار إيجيس","حماية الفريق"],["Resolve","العزيمة","تقليل الضرر"],["Guardian Oath","قسم الحارس","تعزيز دفاع الفريق"] ],
 ninja:[ ["Shadow Dash","اندفاع الظل","حركة سريعة"],["Twin Flash","الوميض المزدوج","ضربتان متتاليتان"],["Smoke Veil","ستار الدخان","مراوغة"],["Phantom Step","خطوة الشبح","تنقل خاطف"] ],
 samurai:[ ["Iaido","إيادو","ضربة دقيقة"],["Crescent Cut","القطع الهلالي","هجوم قوسي"],["Focused Spirit","الروح المركزة","تعزيز القوة"],["Final Horizon","الأفق الأخير","مهارة نهائية"] ]
};
export const BOSSES = REGIONS.map(r=>({...r.boss,region:r.name,regionAr:r.ar,regionId:r.id}));
export const QUESTS = REGIONS.flatMap((r,i)=>[
 {id:`${r.id}_hunt`,title:`${r.name} Hunter`,ar:`صياد ${r.ar}`,regionId:r.id,minLevel:r.minLevel,objective:"اهزم وحوش المنطقة",target:8,rewardXp:120+i*180,rewardGold:80+i*100},
 {id:`${r.id}_gather`,title:`Gathering Expedition`,ar:`رحلة جمع الموارد`,regionId:r.id,minLevel:r.minLevel,objective:"اجمع موارد المنطقة",target:5,rewardXp:90+i*150,rewardGold:100+i*110},
 {id:`${r.id}_boss`,title:`The Regional Guardian`,ar:`حارس ${r.ar}`,regionId:r.id,minLevel:Math.max(50,r.minLevel),objective:"شارك في تحدي الزعيم",target:1,rewardXp:500+i*250,rewardGold:500+i*150}
]);
export const RECIPES = [
 {id:"recipe_basic_sword",name:"Basic Adventurer Sword",ar:"سيف المغامر",output:"weapon_guardian_1",quantity:1,gold:50,ingredients:{iron_ore:5,hardwood:2}},
 {id:"recipe_wizard_staff",name:"Apprentice Staff",ar:"عصا المتدرب",output:"weapon_wizard_1",quantity:1,gold:65,ingredients:{hardwood:4,mana_dust:2}},
 {id:"recipe_ninja_daggers",name:"Silent Daggers",ar:"خناجر الصمت",output:"weapon_ninja_1",quantity:1,gold:70,ingredients:{iron_ore:4,beast_hide:2}},
 {id:"recipe_samurai_katana",name:"Wayfarer Katana",ar:"كاتانا الرحالة",output:"weapon_samurai_1",quantity:1,gold:75,ingredients:{iron_ore:6,hardwood:1}},
 {id:"recipe_health_potion",name:"Health Potion",ar:"جرعة صحة",output:"health_potion_m",quantity:2,gold:15,ingredients:{green_herb:3,slime_gel:2}},
 {id:"recipe_mana_potion",name:"Mana Potion",ar:"جرعة مانا",output:"mana_potion_m",quantity:2,gold:20,ingredients:{green_herb:2,mana_dust:2}},
 {id:"recipe_iron_helm",name:"Iron Helm",ar:"خوذة حديدية",output:"armor_helmet_1",quantity:1,gold:40,ingredients:{iron_ore:8,beast_hide:1}},
 {id:"recipe_forest_chest",name:"Forest Chestguard",ar:"درع حارس الغابة",output:"armor_chest_2",quantity:1,gold:220,ingredients:{whisper_bark:6,venom_crystal:2}},
 {id:"recipe_ember_boots",name:"Ember Boots",ar:"أحذية الجمر",output:"armor_boots_3",quantity:1,gold:450,ingredients:{ember_stone:5,fire_crystal:3}},
 {id:"recipe_frost_gloves",name:"Frost Gloves",ar:"قفازات الصقيع",output:"armor_gloves_4",quantity:1,gold:700,ingredients:{frost_shard:6,glacier_ore:3}},
 {id:"recipe_dusk_ring",name:"Dusk Ring",ar:"خاتم الغسق",output:"dusk_eye",quantity:1,gold:1200,ingredients:{dark_core:2,mire_pearl:2}},
 {id:"recipe_astral_seal",name:"Astral Seal",ar:"الختم النجمي",output:"astral_seal",quantity:1,gold:3000,ingredients:{aether_crystal:5,star_fragment:3}}
];
