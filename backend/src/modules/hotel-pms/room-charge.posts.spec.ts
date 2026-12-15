import { buildRoomChargePosts } from "./room-charge.posts";

const items = [
  { id: "a", quantity: 2, subtotal: "100.00", productName: "Adana" },
  { id: "b", quantity: 1, subtotal: "25.50", productName: "Ayran" },
  // combo parent (0₺) and its child
  { id: "c", quantity: 1, subtotal: "0", productName: "Menü" },
  {
    id: "d",
    parentOrderItemId: "c",
    quantity: 1,
    subtotal: "40.00",
    productName: "Burger",
  },
];
const base = {
  items,
  orderNumber: "1042",
  discount: 0,
  alreadyPaid: 0,
  departmentId: "HR:37",
  revenueAccountId: "HR:62",
};

describe("buildRoomChargePosts", () => {
  it("itemizes a whole, undiscounted bill", () => {
    const posts = buildRoomChargePosts({ ...base, amount: 165.5 });
    expect(posts.map((p) => [p.product_name, p.quantity, p.amount])).toEqual([
      ["Adana", 2, 100],
      ["Ayran", 1, 25.5],
      ["Burger", 1, 40],
    ]);
    expect(posts[0]).toMatchObject({
      post_type: "expense",
      department_id: "HR:37",
      revenue_account_id: "HR:62",
      product_id: null,
    });
  });

  it("sends one line for a partial charge", () => {
    const posts = buildRoomChargePosts({
      ...base,
      amount: 65.5,
      alreadyPaid: 100,
    });
    expect(posts).toHaveLength(1);
    expect(posts[0]).toMatchObject({
      product_name: "Adisyon #1042",
      quantity: 1,
      amount: 65.5,
    });
  });

  it("sends one line for a discounted bill so the folio matches the till", () => {
    const posts = buildRoomChargePosts({
      ...base,
      amount: 150,
      discount: 15.5,
    });
    expect(posts).toHaveLength(1);
    expect(posts[0].amount).toBe(150);
  });
});
