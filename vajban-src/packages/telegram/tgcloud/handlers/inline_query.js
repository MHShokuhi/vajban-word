import { api } from "sdk";
import { fixed } from "../lib/reply.js";

export default async function (query) {
    const text = (query.query ?? "").trim();
    if (!text) {
        await api.answerInlineQuery({ inline_query_id: query.id, results: [], cache_time: 0 });
        return;
    }
    const r = await fixed(text);
    const out = r ? r.text : text;
    await api.answerInlineQuery({
        inline_query_id: query.id,
        cache_time: 0,
        is_personal: true,
        results: [
            {
                type: "article",
                id: "fixed",
                title: r ? "فرستادن متن درست‌شده ✓" : "ایراد قطعی‌ای پیدا نشد ✓",
                description: out.slice(0, 120),
                input_message_content: { message_text: out }
            }
        ]
    });
}
