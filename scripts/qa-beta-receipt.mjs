import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

const source = readFileSync(new URL("../app.js", import.meta.url), "utf8");
const start = source.indexOf("function requestChat(");
const end = source.indexOf("function renderMyPage(", start);
assert.ok(start >= 0 && end > start);
const spot = { innerHTML: "" };
const chat = { id: "room", requestId: "request", itemId: "item", status: "active" };
const state = { portal: { chats: [{ ...chat, requestId: "other" }, chat] } };
const { renderChatReceipt, requestChat } = runInNewContext(
  source.slice(start, end) + "\n({ renderChatReceipt, requestChat });",
  { state, $: () => spot, escapeHtml: value => value }
);
assert.equal(requestChat({ id: "request", item_id: "item" }).requestId, "request");

for (const type of ["lost", "found"]) {
  for (const side of ["sent", "received"]) {
    for (const status of ["requested", "chatting", "meeting", "completed"]) {
      const request = { id: "request", item_post_type: type, status };
      state.portal.sent = side === "sent" ? [request] : [];
      state.portal.received = side === "received" ? [request] : [];
      renderChatReceipt(chat);
      const eligible = ["requested", "chatting", "meeting"].includes(status) &&
        side === (type === "lost" ? "received" : "sent");
      assert.equal(spot.innerHTML.includes("물건 받았어요"), eligible, `${type}/${side}/${status}`);
      renderChatReceipt({ ...chat, status: "closed" });
      assert.equal(spot.innerHTML, "");
    }
  }
}
console.log("베타 검증 통과: 채팅방 요청 연결 및 수령 버튼 역할/상태 16가지");
