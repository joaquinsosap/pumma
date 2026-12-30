import { expect, it } from "vitest";
import { storyTopics } from "@/lib/news-topics";

const ids = (source: string, title: string) =>
  storyTopics(source, title).map((t) => t.id);

it("uses publisher shorthand only in the right feed", () => {
  expect(ids("GitHub", "Actions runner images")).toEqual([
    "runners",
    "githubactions",
  ]);
  expect(ids("AWS", "New actions for a runner")).toEqual([]);
  expect(ids("AWS", "Aurora and Lambda")).toEqual(["lambda", "aurora"]);
  expect(ids("Kubernetes", "From alpha to stable: pod scheduling")).toEqual([
    "kubernetes",
  ]);
});

it("does not assume that Kubernetes users run a particular add-on or managed service", () => {
  expect(ids("AWS", "Amazon Elastic Kubernetes Service (EKS) update")).toEqual([
    "eks",
  ]);
  expect(
    ids("Kubernetes", "Kubernetes Gateway API reaches a milestone"),
  ).toEqual(["gatewayapi"]);
  expect(ids("Kubernetes", "Kubernetes 1.36")).toEqual(["kubernetes"]);
});

it("does not make a connection from broad industry terms alone", () => {
  expect(ids("GitHub", "Cloud security and CI deployments at GitHub")).toEqual(
    [],
  );
  expect(ids("AWS", "Operations and automation on AWS")).toEqual([]);
});

it("takes a clear subject from the opening sentence but ignores incidental mentions", () => {
  const about = (brief: string) =>
    storyTopics("AWS", "More options for managed clusters", brief).map(
      (t) => t.id,
    );
  expect(about("Amazon EKS now supports more node types.")).toEqual(["eks"]);
  expect(about("Teams can also export metrics to CloudWatch.")).toEqual([]);
  expect(about("EKS, ECS and Fargate are just a few examples.")).toEqual([]);
});
