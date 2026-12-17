import { describe, expect, it } from "vitest";
import { fuzzyPick } from "./fuzzy";

const depts = ["Human Resources", "Admissions", "Accounts & Finance", "Information Technology", "Academics"];
const people = ["Swati Khanna", "Swati Sharma", "Parth Sanghvi", "Reshma Chaugule"];
const types = ["Feature", "Enhancement", "Bug fix", "Support", "Data request"];

describe("fuzzyPick: forgiving choice matching", () => {
  it("finds the choice despite spelling mistakes", () => {
    expect(fuzzyPick("humn resorces", depts)).toEqual({ match: "Human Resources" });
    expect(fuzzyPick("admision", depts)).toEqual({ match: "Admissions" });
    expect(fuzzyPick("bug fx", types)).toEqual({ match: "Bug fix" });
    expect(fuzzyPick("suport", types)).toEqual({ match: "Support" });
    expect(fuzzyPick("Reshma Chougule", people)).toEqual({ match: "Reshma Chaugule" });
  });

  it("understands initials and first names", () => {
    expect(fuzzyPick("HR", depts)).toEqual({ match: "Human Resources" });
    expect(fuzzyPick("IT", depts)).toEqual({ match: "Information Technology" });
    expect(fuzzyPick("parth", people)).toEqual({ match: "Parth Sanghvi" });
  });

  it("takes the start of a long name", () => {
    expect(fuzzyPick("marketing", ["Marketing & Communication", "Admissions"])).toEqual({ match: "Marketing & Communication" });
    expect(fuzzyPick("karan", ["Karan Kharat", "Parth Sanghvi"])).toEqual({ match: "Karan Kharat" });
  });

  it("asks when it could be several, and says none for nonsense", () => {
    expect(fuzzyPick("swati", people)).toEqual({ candidates: ["Swati Khanna", "Swati Sharma"] });
    expect(fuzzyPick("zzqx", depts)).toEqual({ none: true });
  });
});
