// Gộp danh sách bong bóng: chat đọc từ giao diện Zalo + chat chỉ biết qua thông báo. Hàm thuần, có test.
const norm = (s) => String(s).replace(/\s+/g, ' ').trim().toLowerCase(); // tên trong danh sách có &nbsp;, tiêu đề thông báo thì không

// notifs: Map(normTitle -> {title, body, icon, count, ts}). Hàm này xóa khỏi notifs các mục hết hạn hoặc đã có trong danh sách.
function composeList(lastList, notifs, now, ttl, max = 10) {
  const names = new Set(lastList.map((c) => norm(c.name)));
  for (const [k, n] of notifs) if (now - n.ts > ttl || names.has(k)) notifs.delete(k);
  const extra = [...notifs.values()].map((n) => ({
    key: 'n:' + n.title, name: n.title, avatar: /^https?:/.test(n.icon) ? n.icon : '', last: n.body.slice(0, 80), unread: n.count, muted: false,
  }));
  return lastList.concat(extra).slice(0, max);
}

module.exports = { norm, composeList };
