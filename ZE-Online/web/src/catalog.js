export const CLASSES = {
  wizard: {
    id: "wizard", name: "Wizard", ar: "الساحر", portrait: "./assets/portraits/wizard.png",
    idle: "./assets/characters/craftpix-net-529677-free-wizard-sprite-sheets-pixel-art/Fire_Wizard_Idle.png",
    run: "./assets/characters/craftpix-net-529677-free-wizard-sprite-sheets-pixel-art/Fire_Wizard_Run.png",
    idleFrames: 7, runFrames: 8, damage: 12, description: "سحر بعيد المدى ومهارات دعم وشفاء.",
  },
  guardian: {
    id: "guardian", name: "Guardian", ar: "الحارس", portrait: "./assets/portraits/guardian.png",
    idle: "./assets/characters/craftpix-net-803217-free-knight-character-sprites-pixel-art/Knight_1_Idle.png",
    run: "./assets/characters/craftpix-net-803217-free-knight-character-sprites-pixel-art/Knight_1_Run.png",
    idleFrames: 4, runFrames: 8, damage: 10, description: "دفاع مرتفع وحماية للفريق.",
  },
  ninja: {
    id: "ninja", name: "Ninja", ar: "النينجا", portrait: "./assets/portraits/ninja.png",
    idle: "./assets/characters/craftpix-net-453698-free-shinobi-sprites-pixel-art/Shinobi_Idle.png",
    run: "./assets/characters/craftpix-net-453698-free-shinobi-sprites-pixel-art/Shinobi_Run.png",
    idleFrames: 6, runFrames: 8, damage: 11, description: "سرعة عالية ومراوغة وهجمات خاطفة.",
  },
  samurai: {
    id: "samurai", name: "Samurai", ar: "الساموراي", portrait: "./assets/portraits/samurai.png",
    idle: "./assets/characters/craftpix-net-123681-free-samurai-pixel-art-sprite-sheets/Samurai_Idle.png",
    run: "./assets/characters/craftpix-net-123681-free-samurai-pixel-art-sprite-sheets/Samurai_Run.png",
    idleFrames: 6, runFrames: 9, damage: 13, description: "قتال متوازن وضربات دقيقة.",
  },
};

export const ITEMS = {
  slime_gel: { name: "Slime Gel", ar: "جل السلايم", rarity: "Common", icon: "🟢", description: "مادة أساسية للصناعة." },
  green_herb: { name: "Green Herb", ar: "عشبة خضراء", rarity: "Uncommon", icon: "🌿", description: "مكون لصناعة الجرعات." },
  iron_ore: { name: "Iron Ore", ar: "خام الحديد", rarity: "Common", icon: "⛏️", description: "خام يستخدم عند الحداد." },
};

export const xpRequired = (level) => Math.floor(45 + level * level * 2.5);
