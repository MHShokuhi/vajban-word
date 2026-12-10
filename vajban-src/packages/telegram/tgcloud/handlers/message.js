import { api } from "sdk";
import { WELCOME, fixed } from "../lib/reply.js";

export default async function (message) {
    const text = message.text ?? message.caption;
    if (!text) return;
    const chat_id = message.chat.id;
    if (/^\/(start|help)\b/.test(text)) {
        await api.sendMessage({ chat_id, text: WELCOME });
        return;
    }
    const r = await fixed(text);
    if (!r) {
        await api.sendMessage({ chat_id, text: "ایراد قطعی‌ای پیدا نشد ✓", reply_parameters: { message_id: message.message_id } });
        return;
    }
    await api.sendMessage({ chat_id, text: r.text, reply_parameters: { message_id: message.message_id } });
    await api.sendMessage({ chat_id, text: r.note });
}
