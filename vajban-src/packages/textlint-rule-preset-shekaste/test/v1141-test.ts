import TextLintTester from "textlint-tester";
import spokenRa from "../src/rules/spoken-ra";

// 1.14.1: a presentation form or a kashida is inside the word, not its edge: «رو» of «ﻣﺷروﻋﯾﺗﯽ» is not the word «رو»
new TextLintTester().run("spoken-ra: no piece of a word in presentation forms (1.14.1)", spokenRa, {
    valid: ["ﻣﺷروﻋﯾﺗﯽ نظام", "ﻣﺷـرو"],
    invalid: [{ text: "کتاب رو خوندم", errors: [{}] }],
});
