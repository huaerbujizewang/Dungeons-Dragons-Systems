"use strict";

const SPELLS = (() => {
  const levelPages = ["0环", "一环", "二环", "三环", "四环", "五环"];
  const root = "https://5echm.aivu.top/topics/玩家手册2024/法术详述/";
  const seconds = text => {
    const value = text.replaceAll("一","1").match(/(\d+)(轮|分钟|小时|日)/);
    if (!value) return text === "立即" ? 0 : null;
    return Number(value[1]) * {"轮":6,"分钟":60,"小时":3600,"日":86400}[value[2]];
  };
  const cards = new Map(SPELL_CATALOG.map(row => {
    const [id,name,english,level,school,classes,castingTime,range,components,duration,ritual,material,anchor] = row;
    return [id, Object.freeze({
      id,name,english,level,school,classes:Object.freeze(classes),castingTime,range,components,duration,ritual,
      concentration:duration.startsWith("专注"), seconds:seconds(duration),
      material:material && Object.freeze({gold:material[0],consumed:material[1]}),
      source:id === "absorb-elements" ? "https://www.dndbeyond.com/spells/2368-absorb-elements" :
        encodeURI(root + levelPages[level] + ".htm") + "#" + encodeURIComponent(anchor),
      support:Object.hasOwn(SPELL_EFFECTS,id) ? "encounter" : "adapter"
    })];
  }));
  const aliases = new Map([...cards.values()].flatMap(spell =>
    [[spell.name,spell.id],[spell.english.toLowerCase(),spell.id]]));
  const get = name => cards.get(aliases.get(String(name).toLowerCase()) ?? aliases.get(name) ?? name);
  const list = ({minLevel=0,maxLevel=5,level,characterClass,support}={}) => [...cards.values()].filter(card =>
    card.level >= minLevel && card.level <= maxLevel && (level == null || card.level === level) &&
    (!characterClass || card.classes.includes(characterClass)) && (!support || card.support === support));
  const fail = (code, spell) => ({ok:false,code,spell});
  const hooks = new Map();
  function register(id, adapter) {
    const card = get(id);
    if (!card || typeof adapter?.canCast !== "function" || typeof adapter?.apply !== "function") return false;
    hooks.set(card.id,adapter);
    return true;
  }
  const cast = (dungeon,id,request) => {
    const card = get(id);
    if (!card) return fail("unknown-spell");
    const result = SPELL_RUNTIME.cast(dungeon,card,request ?? {},hooks.get(card.id));
    return {...result,spell:card};
  };
  const hex = Object.freeze({
    blindness: Object.freeze({id:"blindness-deafness",name:get("blindness-deafness").name,save:"con",color:"#c893fa"}),
    fire: Object.freeze({id:"faerie-fire",name:get("faerie-fire").name,save:"dex",color:"#d780fc",halfSize:2}),
    grease: Object.freeze({id:"grease", name:get("grease").name,save:"dex",color:"#bea95f",halfSize:1}),
    illusion: Object.freeze({id:"minor-illusion",name:get("minor-illusion").name,color:"#91baf0"})
  });
  const moveZone = (dungeon,caster,zoneId,point) => SPELL_RUNTIME.moveZone(dungeon,caster,zoneId,point);
  const wake = (dungeon,helper,target) => SPELL_RUNTIME.wake(dungeon,helper,target);
  return Object.freeze({get,list,cast,register,moveZone,wake,hex});
})();
