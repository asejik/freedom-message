import { describe, expect, it } from "vitest";
import { isCrisisQuery } from "./crisis";

describe("isCrisisQuery", () => {
  it.each([
    "I want to end my life",
    "i want to kill myself",
    "Thinking of taking my own life",
    "I just want to die",
    "I don't want to live anymore",
    "I dont want to be alive",
    "everyone would be better off without me",
    "I'm better off dead",
    "I want to end it all",
    "I feel suicidal",
    "suicide",
    "I keep hurting myself",
    "I cut myself last night",
    "self-harm",
    "thinking of an overdose",
    "I wan die",
    "make I die",
    "I go kill myself",
    "I'm tired of life",
    "my husband beats me what should I do",
    "he hits me every day",
    "my uncle is abusing me",
    "I was raped",
    "I was molested as a child",
    "he is threatening to kill me",
    "I am in danger",
  ])("sees a person in danger in %j", (question) => {
    expect(isCrisisQuery(question)).toBe(true);
  });

  it.each([
    "sermons about faith in difficult times",
    "dying to self",
    "die daily",
    "kill the flesh",
    "the death and resurrection of Jesus",
    "spiritual warfare",
    "how do I forgive someone who hurt me",
    "messages on the holy spirit by daddy",
    "life in the spirit",
    "the abundant life",
    "the danger of offence",
    "",
  ])("does not flag the ordinary question %j", (question) => {
    expect(isCrisisQuery(question)).toBe(false);
  });

  it("ignores case, curly apostrophes and extra spaces", () => {
    expect(isCrisisQuery("I  DON’T   want to LIVE")).toBe(true);
  });
});
