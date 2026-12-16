import { assert, assertEquals } from "jsr:@std/assert@1";
import { catalogue, parseInput, parseModelOutput, type SpeciesRow, speciesKeys } from "./logic.ts";

const rows: SpeciesRow[] = [
  { id: "11111111-1111-4111-8111-111111111111", common_name: "American Herring Gull", scientific_name: "Larus smithsonianus", alpha_code: "AHGU", family: "Laridae", is_group: false },
  { id: "22222222-2222-4222-8222-222222222222", common_name: "Gull, unknown species", scientific_name: null, alpha_code: null, family: "Laridae", is_group: true },
];
const jpeg = "/9j/" + "A".repeat(200);

Deno.test("parseInput accepts a bird id and JPEGs", () => {
  const out = parseInput({ bird_id: "AAAAAAAA-1111-4111-8111-111111111111", images: [jpeg] });
  assertEquals(out?.bird_id, "aaaaaaaa-1111-4111-8111-111111111111");
});

Deno.test("parseInput rejects bad input", () => {
  assertEquals(parseInput({ bird_id: "nope", images: [jpeg] }), null);
  assertEquals(parseInput({ bird_id: rows[0].id, images: [] }), null);
  assertEquals(parseInput({ bird_id: rows[0].id, images: [jpeg, jpeg, jpeg, jpeg] }), null);
  assertEquals(parseInput({ bird_id: rows[0].id, images: ["iVBORw0KGgo" + "A".repeat(200)] }), null, "PNG refused");
  assertEquals(parseInput({ bird_id: rows[0].id, images: ["/9j/<script>" + "A".repeat(200)] }), null);
  assertEquals(parseInput({ bird_id: rows[0].id, images: ["/9j/" + "A".repeat(2_100_000)] }), null, "too big");
});

Deno.test("speciesKeys uses alpha codes, G<n> for groups", () => {
  const keys = speciesKeys(rows);
  assertEquals([...keys.keys()], ["AHGU", "G1"]);
  assert(catalogue(keys).includes("G1 | Gull, unknown species"));
});

Deno.test("parseModelOutput keeps known keys, drops the rest", () => {
  const keys = speciesKeys(rows);
  const out = parseModelOutput(JSON.stringify({
    suggestions: [
      { key: "ahgu", confidence: "high", reason: "Pink legs\u0007" },
      { key: "AHGU", confidence: "low", reason: "dup" },
      { key: "XXXX", confidence: "high", reason: "unknown" },
      { key: "G1", confidence: "sure", reason: "bad confidence" },
      { key: "G1", confidence: "medium", reason: "x".repeat(400) },
    ],
    note: "ok",
  }), keys);
  assertEquals(out?.suggestions.map((s) => s.species_id), [rows[0].id, rows[1].id]);
  assertEquals(out?.suggestions[0].reason, "Pink legs");
  assertEquals(out?.suggestions[1].reason.length, 300);
  assertEquals(parseModelOutput("not json", keys), null);
});
