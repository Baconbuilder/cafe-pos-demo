// Shared data shapes. Prices are whole New Taiwan dollars (integers).

export type PaymentMethod = "cash" | "linepay";
export type OrderType = "dine_in" | "takeout";
/** "merged": its items were moved onto another table's order (併桌); it holds nothing itself. */
export type OrderStatus = "open" | "paid" | "void" | "merged";

export interface OptionChoice {
  id: string;
  name: string;
  /** Added to the item's price when chosen (0 for most choices). */
  delta: number;
}

export interface OptionGroup {
  id: string;
  name: string;
  /** Staff must pick one before adding the item. */
  required: boolean;
  choices: OptionChoice[];
}

export interface MenuItem {
  id: string;
  categoryId: string;
  name: string;
  /** 內用 price. */
  price: number;
  /** 外帶 price; when missing, takeout uses the 內用 price. */
  takeoutPrice?: number | null;
  soldOut: boolean;
  /** Shown in the 常用 tab as well as its own category. */
  pinned: boolean;
  optionGroupIds: string[];
}

export interface Category {
  id: string;
  name: string;
}

export interface Menu {
  categories: Category[];
  items: MenuItem[];
  optionGroups: OptionGroup[];
  /** Amount the 改價 dialog's 折扣 button takes off one unit. Missing = DEFAULT_DISCOUNT; 0 hides the button. */
  discount?: number;
}

export const DEFAULT_DISCOUNT = 30;

export interface TableDef {
  id: string;
  name: string;
  seats: number;
  shape: "square" | "round";
  /** Position of the top-left corner, as a percentage of the floor area. */
  x: number;
  y: number;
  /** Which floor (e.g. "1F"); missing means the first floor. */
  floor?: string;
}

/** Something drawn on the floor for orientation (e.g. the counter). Not tappable. */
export interface FloorFixture {
  id: string;
  name: string;
  /** Top-left corner and size, as percentages of the floor area. */
  x: number;
  y: number;
  w: number;
  h: number;
  floor?: string;
}

export interface FloorPlan {
  tables: TableDef[];
  fixtures?: FloorFixture[];
  /** Floor names in order, e.g. ["1F", "2F"]. Missing means a single floor. */
  floors?: string[];
}

export interface ShopSettings {
  shopName: string;
  /** Orders before this hour (Taiwan time) count toward the previous business day. */
  dayCutoffHour: number;
}

export interface ChosenOption {
  groupName: string;
  choiceName: string;
  delta: number;
}

export interface OrderLine {
  id: string;
  itemId: string | null;
  name: string;
  /** Price charged for one unit: base price plus option deltas, or the price staff typed in. */
  unitPrice: number;
  /** The unit price before staff changed it (e.g. a discount). Missing if unchanged. */
  listPrice?: number;
  qty: number;
  options: ChosenOption[];
  note?: string;
  /** Set while this line sits on another table's order after 併桌, so 取消併桌 can send it back. */
  fromOrderId?: string;
}

/** A table joined onto this order by 併桌. */
export interface MergedTable {
  id: string;
  name: string;
  /** The order its items came from, if it had ordered before joining. */
  orderId?: string;
}

export interface Payment {
  method: PaymentMethod;
  /** Cash handed over by the guest, if entered. */
  received?: number;
}

export interface Order {
  id: string;
  businessDate: string;
  /** Daily order number, starting at 1 each business day. */
  number: number;
  type: OrderType;
  tableId: string | null;
  tableName: string | null;
  status: OrderStatus;
  lines: OrderLine[];
  total: number;
  openedAt: number;
  updatedAt: number;
  paidAt?: number | null;
  payment?: Payment | null;
  voidReason?: string | null;
  voidedAt?: number | null;
  /** Set when staff clear the table after the guests leave. */
  clearedAt?: number | null;
  /** Other tables joined onto this order (併桌). */
  mergedTables?: MergedTable[];
  /** For a "merged" order: the order its items went to. */
  mergedInto?: string | null;
  /** For a bill paid separately (拆帳): the order it was split from. */
  splitFrom?: string | null;
}

export type ConfigKey = "menu" | "floor" | "settings";

export interface ConfigValueMap {
  menu: Menu;
  floor: FloorPlan;
  settings: ShopSettings;
}

export interface ConfigDoc<K extends ConfigKey = ConfigKey> {
  key: K;
  value: ConfigValueMap[K];
  updatedAt: number;
}
