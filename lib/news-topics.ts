// What a story of the DevOps wire is about, and why that matters to anybody.
// Use stricter names in private work than in a publisher’s headline.
// "AWS", "GitHub" and "CI" are left out on purpose: a story and a task that
// share only those have nothing to do with each other.

export type Topic = {
  id: string;
  name: string;
  /** Finds it in anybody's words. A word with a second meaning needs its company: "github actions", never "actions". */
  words: RegExp;
  /** Finds it in a publisher's title, where the short name is enough. */
  title?: RegExp;
  /** The only publisher `title` holds for, when others use the word for something else. */
  from?: string;
  /** What it is, for somebody who does not use it. */
  is: string;
  /** Ends "It can change how ...". True of any story about it: advice here would fit another one. */
  how: string;
  /** Whoever works with it works with this other topic too. */
  on?: "kubernetes";
};

// The narrow ones first: the first that fits is what the story is about.
export const topics: Topic[] = [
  {
    id: "karpenter",
    name: "Karpenter",
    words: /\bkarpenter\b/i,
    is: "adds and removes Kubernetes nodes as the load changes",
    how: "nodes are picked and what they cost",
    on: "kubernetes",
  },
  {
    id: "ingressnginx",
    name: "Ingress NGINX",
    words: /\b(ingress[- ]nginx|nginx[- ]ingress)\b/i,
    is: "lets outside traffic into many Kubernetes clusters",
    how: "traffic gets into a cluster",
    on: "kubernetes",
  },
  {
    id: "gatewayapi",
    name: "Gateway API",
    words: /\bGateway API\b|\b(kubernetes|k8s) gateway api\b/,
    title: /\bgateway api\b/i,
    from: "Kubernetes",
    is: "is the newer way to let traffic into Kubernetes, after Ingress",
    how: "traffic gets into a cluster",
    on: "kubernetes",
  },
  {
    id: "helm",
    name: "Helm",
    words:
      /\bhelm[- ]?(charts?|releases?|values|repos?|upgrades?|files?|install|deployments?)\b/i,
    title: /\bhelm\b/i,
    from: "Kubernetes",
    is: "packages what runs on Kubernetes",
    how: "charts are written and released",
    on: "kubernetes",
  },
  {
    id: "argocd",
    name: "Argo CD",
    words: /\bargo[- ]?cd\b/i,
    is: "keeps a Kubernetes cluster equal to what is in Git",
    how: "changes get from Git to a cluster",
    on: "kubernetes",
  },
  {
    id: "etcd",
    name: "etcd",
    words: /\betcd\b/i,
    is: "holds everything a Kubernetes cluster knows about itself",
    how: "clusters are backed up and upgraded",
  },
  {
    id: "eks",
    name: "EKS",
    words: /\beks(ctl)?\b|\belastic kubernetes service\b/i,
    is: "runs Kubernetes on AWS",
    how: "clusters are upgraded, scaled and patched",
    on: "kubernetes",
  },
  {
    id: "fargate",
    name: "Fargate",
    words: /\bfargate\b/i,
    is: "runs containers on AWS with no servers to look after",
    how: "containers are sized and paid for",
  },
  {
    id: "ecs",
    name: "ECS",
    words:
      /\b(aws|amazon) ecs\b|\becs (clusters?|services?|tasks?|fargate)\b|\belastic container service\b/i,
    title: /\becs\b/i,
    from: "AWS",
    is: "runs containers on AWS without Kubernetes",
    how: "containers are deployed and scaled",
  },
  {
    id: "ecr",
    name: "ECR",
    words: /\becr\b|\belastic container registry\b/i,
    is: "stores container images on AWS",
    how: "images are stored, scanned and pulled",
  },
  {
    id: "lambda",
    name: "Lambda",
    words: /\baws lambdas?\b|\blambda (layers?|triggers?|runtimes?)\b/i,
    title: /\blambda\b/i,
    from: "AWS",
    is: "runs code on AWS with no servers to look after",
    how: "functions are run, limited and paid for",
  },
  {
    id: "dynamodb",
    name: "DynamoDB",
    words: /\bdynamo ?db\b/i,
    is: "is the key and value database of AWS",
    how: "tables are read, scaled and paid for",
  },
  {
    id: "aurora",
    name: "Aurora",
    words:
      /\b(amazon|aws) aurora\b|\baurora (postgres(ql)?|mysql|serverless|cluster|dsql)\b/i,
    title: /\baurora\b/i,
    from: "AWS",
    is: "is the managed SQL database AWS built itself",
    how: "databases are upgraded and scaled",
  },
  {
    id: "rds",
    name: "RDS",
    words: /\bRDS\b/,
    is: "runs ordinary SQL databases on AWS",
    how: "databases are upgraded, backed up and sized",
  },
  {
    id: "elasticache",
    name: "ElastiCache",
    words: /\belasti ?cache\b/i,
    is: "runs Redis, Valkey and Memcached on AWS",
    how: "caches are sized and upgraded",
  },
  {
    id: "opensearch",
    name: "OpenSearch",
    words:
      /\bopen ?search (service|cluster|domain|index|dashboards?|serverless)\b|\bOpenSearch\b/,
    title: /\bopensearch\b/i,
    is: "searches logs and text on AWS",
    how: "logs are stored and searched",
  },
  {
    id: "msk",
    name: "MSK",
    words: /\bMSK\b/,
    is: "runs Kafka on AWS",
    how: "Kafka clusters are run and scaled",
  },
  {
    id: "eventbridge",
    name: "EventBridge",
    words: /\bevent ?bridge\b/i,
    is: "passes events between AWS services",
    how: "events are sent and scheduled",
  },
  {
    id: "stepfunctions",
    name: "Step Functions",
    words: /\b(aws|amazon) step functions?\b/i,
    title: /\bstep functions\b/i,
    from: "AWS",
    is: "chains AWS services into one process",
    how: "long processes are run and retried",
  },
  {
    id: "sqs",
    name: "SQS",
    words: /\bSQS\b/,
    is: "is the message queue of AWS",
    how: "messages are queued and retried",
  },
  {
    id: "apigateway",
    name: "API Gateway",
    words: /\b(aws|amazon) api gateway\b/i,
    title: /\bapi gateway\b/i,
    from: "AWS",
    is: "puts a public address in front of services on AWS",
    how: "requests are let in and limited",
  },
  {
    id: "cloudfront",
    name: "CloudFront",
    words: /\bcloudfront\b/i,
    is: "serves sites from close to their visitors",
    how: "pages are cached and protected",
  },
  {
    id: "route53",
    name: "Route 53",
    words: /\broute ?53\b/i,
    is: "is the DNS of AWS",
    how: "names are resolved and checked",
  },
  {
    id: "transitgateway",
    name: "Transit Gateway",
    words: /\btransit gateways?\b/i,
    is: "connects many AWS networks in one place",
    how: "networks are joined",
  },
  {
    id: "privatelink",
    name: "PrivateLink",
    words: /\bprivatelink\b/i,
    is: "reaches a service on AWS without the public internet",
    how: "private services are reached",
  },
  {
    id: "elb",
    name: "Elastic Load Balancing",
    words:
      /\b(ALB|NLB)s?\b|\b(application|network|elastic) load balanc(ers?|ing)\b/,
    title:
      /\b(application|network|elastic) load balanc(ers?|ing)\b|\b(ALB|NLB)\b/i,
    is: "spreads traffic over servers on AWS",
    how: "traffic is spread and checked",
  },
  {
    id: "vpc",
    name: "VPC",
    words: /\bVPCs?\b/,
    is: "is the private network everything on AWS sits in",
    how: "networks are laid out and opened",
  },
  {
    id: "secretsmanager",
    name: "Secrets Manager",
    words: /\b(aws )?secrets manager\b/i,
    is: "keeps passwords and keys on AWS",
    how: "secrets are stored and rotated",
  },
  {
    id: "iam",
    name: "IAM",
    words: /\bIAM\b/,
    is: "decides who may do what on AWS",
    how: "access is given and checked",
  },
  {
    id: "cloudtrail",
    name: "CloudTrail",
    words: /\bcloudtrail\b/i,
    is: "records who did what in an AWS account",
    how: "an account is audited",
  },
  {
    id: "cloudwatch",
    name: "CloudWatch",
    words: /\bcloudwatch\b/i,
    is: "gathers logs, metrics and alarms on AWS",
    how: "problems are seen and what watching costs",
  },
  {
    id: "cloudformation",
    name: "CloudFormation",
    words: /\bcloudformation\b/i,
    is: "builds AWS resources from a file",
    how: "stacks are changed and checked",
  },
  {
    id: "terraform",
    name: "Terraform",
    words: /\bterraform\b|\btfstate\b/i,
    is: "builds cloud resources from files",
    how: "resources are planned and applied",
  },
  {
    id: "codebuild",
    name: "CodeBuild",
    words: /\bcodebuild\b/i,
    is: "builds and tests code on AWS",
    how: "builds are run and paid for",
  },
  {
    id: "codepipeline",
    name: "CodePipeline",
    words: /\bcodepipeline\b/i,
    is: "takes a change from code to release on AWS",
    how: "releases are run",
  },
  {
    id: "amazonbedrock",
    name: "Bedrock",
    words: /\b(amazon|aws) bedrock\b/i,
    is: "gives AI models from several companies on AWS",
    how: "AI models are reached and paid for",
  },
  {
    id: "s3",
    name: "S3",
    words: /\bS3\b|\bs3 buckets?\b/,
    is: "stores files on AWS, and much of the web with them",
    how: "files are stored, protected and paid for",
  },
  {
    id: "ec2",
    name: "EC2",
    words: /\bec2\b/i,
    is: "is the virtual servers of AWS, under most of its other services",
    how: "servers are picked and paid for",
  },
  {
    id: "runners",
    name: "GitHub runners",
    words: /\b(github|actions)[- ](self[- ]hosted[- ])?runners?\b/i,
    title: /\brunners?\b/i,
    from: "GitHub",
    is: "are the machines GitHub Actions jobs run on",
    how: "jobs are run and what they cost",
  },
  {
    id: "githubactions",
    name: "GitHub Actions",
    words: /\b(github|gh)[- ]actions?\b|\.github\/workflows\b/i,
    title: /\bActions\b|\bworkflow (files?|runs?|dispatch)\b/,
    from: "GitHub",
    is: "builds, tests and releases code from GitHub",
    how: "workflows run and who may start them",
  },
  {
    id: "dependabot",
    name: "Dependabot",
    words: /\bdependabot\b/i,
    is: "updates the packages a project depends on",
    how: "updates and warnings reach a repository",
  },
  {
    id: "secretscanning",
    name: "Secret scanning",
    words: /\bsecret scanning\b/i,
    is: "looks for keys left in code",
    how: "leaked keys are found and stopped",
  },
  {
    id: "codeql",
    name: "Code scanning",
    words: /\bcodeql\b|\bcode scanning\b/i,
    is: "looks for security holes in code",
    how: "holes are found before a release",
  },
  {
    id: "copilot",
    name: "GitHub Copilot",
    words: /\bgithub copilot\b/i,
    title: /\bcopilot\b/i,
    from: "GitHub",
    is: "writes and reviews code with AI",
    how: "it is used, limited and paid for",
  },
  {
    id: "docker",
    name: "Docker",
    words: /\bdocker(file|hub)?\b|\bdocker[- ]compose\b/i,
    is: "packs a program with all it needs to run",
    how: "images are built and run",
  },
  {
    id: "kubernetes",
    name: "Kubernetes",
    words: /\b(kubernetes|k8s|k3s|kubectl|kubelet|kubeadm)\b/i,
    title: /\b(pods?|kube-proxy|control plane)\b/i,
    from: "Kubernetes",
    is: "runs containers at almost every cloud company",
    how: "clusters behave after their next upgrade",
  },
];

// A narrow subject like EKS can include "Kubernetes" in its full name.
// Knowing Kubernetes alone doesn't mean someone uses that service.
export function storyTopics(
  source: string,
  title: string,
  brief = "",
): Topic[] {
  const found = topics.filter(
    (t) =>
      t.words.test(title) ||
      (t.title?.test(title) && (!t.from || t.from === source)),
  );
  // A vague headline sometimes leaves the subject to the first sentence.
  // Accept "Amazon EKS now supports ...", not a list of related services.
  if (!found.length && brief) {
    const opening = brief.replace(/^today,? /i, "");
    const subject = topics.find(({ words }) => {
      const match = words.exec(opening);
      if (
        !match ||
        !/^(?:(?:Amazon|AWS) )?$/i.test(opening.slice(0, match.index))
      )
        return false;
      return /^ (now|can|will|is|are|has|have|supports?|adds?)\b/i.test(
        opening.slice(match.index + match[0].length),
      );
    });
    return subject ? [subject] : [];
  }
  return found.filter((t) => !found.some((specific) => specific.on === t.id));
}
