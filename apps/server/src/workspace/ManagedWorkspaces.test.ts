import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, it } from "@effect/vitest";
import { ProjectId, ThreadId } from "@t3tools/contracts/baseSchemas";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";

import * as ServerConfig from "../config.ts";
import * as JjCli from "../vcs/JjCli.ts";
import * as VcsProcess from "../vcs/VcsProcess.ts";
import * as ManagedWorkspaces from "./ManagedWorkspaces.ts";

const VcsLayer = JjCli.layer.pipe(
  Layer.provideMerge(
    Layer.mergeAll(NodeServices.layer, VcsProcess.layer.pipe(Layer.provide(NodeServices.layer))),
  ),
);

// The stale retry backs off on the real clock, which only the top-level `it` offers.
it.live("adds a workspace when another workspace left the project's checkout stale", () =>
  Effect.scoped(
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const cli = yield* JjCli.JjCli;
      const jj = (root: string, args: ReadonlyArray<string>) =>
        cli.read({ operation: "jj-test", root, args });
      const repo = yield* fileSystem.makeTempDirectoryScoped({ prefix: "t3-managed-ws-" });
      yield* cli.run({
        operation: "jj-test",
        root: repo,
        withoutRepository: true,
        args: ["git", "init", repo],
      });
      yield* fileSystem.writeFileString(path.join(repo, "base.ts"), "base\n");
      yield* jj(repo, ["commit", "-m", "base"]);

      const workspaces = yield* ManagedWorkspaces.ManagedWorkspaces.pipe(
        Effect.provide(
          ManagedWorkspaces.layer.pipe(
            Layer.provide(ServerConfig.layerTest(repo, { prefix: "t3-managed-ws-base-" })),
          ),
        ),
      );
      const create = (title: string) =>
        workspaces.create({
          projectId: ProjectId.make("project"),
          projectRoot: repo,
          threadId: ThreadId.make(title),
          title,
        });

      const first = yield* create("first");
      yield* fileSystem.writeFileString(path.join(first.worktreePath, "added.ts"), "added\n");
      yield* jj(first.worktreePath, ["squash", "--into", "default@-", "--use-destination-message"]);
      yield* create("second");

      assert.strictEqual(yield* fileSystem.readFileString(path.join(repo, "added.ts")), "added\n");
    }),
  ).pipe(Effect.provide(VcsLayer)),
);
