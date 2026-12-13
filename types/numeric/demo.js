// An example answer for watch mode: each part's value, with its unit as a person would type it.
return (key.parts ?? []).map((p) => `${p.answer}${p.unit ? " " + p.unit : ""}`);
