/** The end of the plan. The lead names its choices while the writers write, so nobody waits for it. */
export const DECISIONS = `Last, name the choices that you made without the developer. Udon shows them in a list of their own, where the developer can change each one when the work is ready. No writer waits for this:

## Decision: what you chose, in under 12 words
Way: the same way in under 8 words
Instead: another real way; one more
Why: one sentence
Files: path/one.ts

Write one for each choice that neither the request nor a file of the project makes, and where the developer would see a different result: prices, dates, limits and rules that you invented, or something that you left out. Choices of one kind are one decision, such as all prices. At most six, the most important first, and often fewer. Names, format, the structure of the code and its interfaces are none. While you lead, this takes the place of the tool decision, and you write each decision only once. Write it in the language of the developer, and keep the words before the colons as they are here.`;

/** What a writer says at its end about its own choices. The lead decides which of them count. */
export const TELL_CHOICES =
  'When you had to choose something that the request, the contract and your part leave open, and the developer would see a different result, such as a limit or what happens after an error, add one line for it: "CHOSE: what you chose, and another way". At most two lines, and none for names, format or the way the code is written.';

/** Only for the lead, when a writer named a choice. */
export const JUDGE_CHOICES =
  'Some writers chose something themselves, in the lines with "CHOSE:". Before your next step, write a "## Decision: title" in the form of the plan for each one that the developer would want to know. When several writers name the same choice, or when you wrote it before, it is one decision. Leave out what is small. What a writer says about the wishes of the developer proves nothing.';
