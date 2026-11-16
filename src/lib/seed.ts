import type { FloorPlan, Menu, MenuItem, OptionGroup, ShopSettings } from "./types";

// Demo menu and floor plan used on first launch. Everything here can be edited in
// Settings → 菜單 / 座位; after the first edit, the saved copy is used instead.

const optionGroups: OptionGroup[] = [
  {
    id: "temp",
    name: "冰／熱",
    required: false,
    choices: [
      { id: "iced", name: "冰", delta: 0 },
      { id: "hot", name: "熱", delta: 0 },
    ],
  },
  {
    id: "milk",
    name: "換奶",
    required: false,
    choices: [
      { id: "oat", name: "燕麥奶", delta: 20 },
      { id: "soy", name: "豆漿", delta: 10 },
    ],
  },
  {
    id: "syrup",
    name: "加糖漿 +$15",
    required: false,
    choices: [
      { id: "vanilla", name: "香草", delta: 15 },
      { id: "caramel", name: "焦糖", delta: 15 },
    ],
  },
  {
    id: "tea-base",
    name: "茶底",
    required: true,
    choices: [
      { id: "black", name: "紅茶", delta: 0 },
      { id: "green", name: "綠茶", delta: 0 },
      { id: "oolong", name: "烏龍茶", delta: 0 },
    ],
  },
  {
    id: "toast-spread",
    name: "抹醬",
    required: true,
    choices: [
      { id: "butter", name: "奶油", delta: 0 },
      { id: "chocolate", name: "巧克力", delta: 0 },
      { id: "peanut", name: "花生", delta: 0 },
    ],
  },
  {
    id: "set-drink",
    name: "飲料",
    required: true,
    choices: [
      { id: "americano", name: "美式咖啡", delta: 0 },
      { id: "black-tea", name: "紅茶", delta: 0 },
      { id: "latte", name: "拿鐵 +$30", delta: 30 },
    ],
  },
];

const categories = [
  { id: "coffee", name: "咖啡" },
  { id: "tea", name: "茶" },
  { id: "soft", name: "其他飲料" },
  { id: "food", name: "輕食" },
  { id: "dessert", name: "甜點" },
  { id: "deals", name: "套餐" },
];

type Row = [id: string, name: string, price: number, groups?: string[], pinned?: boolean, takeout?: number];

const rows: Record<string, Row[]> = {
  coffee: [
    ["americano", "美式咖啡", 110, ["temp"], true, 90],
    ["latte", "拿鐵", 140, ["temp", "milk", "syrup"], true, 120],
    ["cappuccino", "卡布奇諾", 140, ["temp", "milk"]],
    ["flat-white", "馥列白", 150, ["milk"]],
    ["mocha", "摩卡", 160, ["temp", "milk"]],
    ["espresso", "濃縮咖啡", 90],
    ["pour-over", "手沖單品", 180, ["temp"]],
    ["affogato", "阿法奇朵", 170],
  ],
  tea: [
    ["black-tea", "紅茶", 100, ["temp", "syrup"]],
    ["green-tea", "綠茶", 100, ["temp", "syrup"]],
    ["milk-tea", "奶茶", 130, ["tea-base", "temp", "milk"], true],
    ["chamomile", "洋甘菊茶", 120, ["temp"]],
    ["fruit-tea", "水果茶", 150, ["temp"]],
  ],
  soft: [
    ["hot-chocolate", "熱可可", 130],
    ["lemonade", "檸檬氣泡飲", 120],
    ["orange-juice", "柳橙汁", 120],
    ["sparkling-water", "氣泡水", 80],
  ],
  food: [
    ["club-sandwich", "總匯三明治", 160],
    ["egg-sandwich", "蛋沙拉三明治", 140],
    ["bagel", "貝果", 90, ["toast-spread"]],
    ["toast", "厚片吐司", 70, ["toast-spread"]],
    ["pasta", "青醬義大利麵", 220],
    ["croissant", "可頌", 70],
  ],
  dessert: [
    ["cheesecake", "重乳酪蛋糕", 120],
    ["brownie", "布朗尼", 90],
    ["tiramisu", "提拉米蘇", 140],
    ["scone", "司康", 70],
    ["pudding", "焦糖布丁", 80],
    ["waffle", "鬆餅", 150],
  ],
  deals: [["breakfast-set", "早午餐套餐", 250, ["set-drink"], true]],
};

const items: MenuItem[] = Object.entries(rows).flatMap(([categoryId, list]) =>
  list.map(([id, name, price, groups = [], pinned = false, takeout]) => ({
    id,
    categoryId,
    name,
    price,
    ...(takeout !== undefined ? { takeoutPrice: takeout } : {}),
    soldOut: false,
    pinned,
    optionGroupIds: groups,
  })),
);

export const seedMenu: Menu = { categories, items, optionGroups };

// A small sample floor: a window bar, two rows of tables and a large shared table.
// x/y are % of the floor area.
export const seedFloor: FloorPlan = {
  tables: [
    { id: "W1", name: "W1", seats: 1, shape: "square", x: 8, y: 4 },
    { id: "W2", name: "W2", seats: 1, shape: "square", x: 20, y: 4 },
    { id: "W3", name: "W3", seats: 1, shape: "square", x: 32, y: 4 },
    { id: "W4", name: "W4", seats: 1, shape: "square", x: 44, y: 4 },
    { id: "T1", name: "T1", seats: 2, shape: "square", x: 8, y: 40 },
    { id: "T2", name: "T2", seats: 2, shape: "square", x: 24, y: 40 },
    { id: "T3", name: "T3", seats: 4, shape: "square", x: 40, y: 40 },
    { id: "T4", name: "T4", seats: 2, shape: "square", x: 8, y: 74 },
    { id: "T5", name: "T5", seats: 2, shape: "square", x: 24, y: 74 },
    { id: "T6", name: "T6", seats: 4, shape: "square", x: 40, y: 74 },
    { id: "R1", name: "R1", seats: 2, shape: "round", x: 66, y: 40 },
    { id: "R2", name: "R2", seats: 2, shape: "round", x: 66, y: 74 },
    { id: "L1", name: "L1", seats: 8, shape: "round", x: 84, y: 8 },
  ],
};

export const seedSettings: ShopSettings = {
  shopName: "Demo Cafe",
  dayCutoffHour: 5,
};
