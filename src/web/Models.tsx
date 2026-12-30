import type { ReactNode } from "react";
import type { ModelProfile, ModelsResponse, ModelsSnapshot } from "../shared/api";
import type { Client } from "./api";
import {
  beatenText,
  costPerTaskText,
  type ModelTable,
  modelTable,
  NO_VALUE,
  scoreText,
  webUrl,
} from "./modelsData";
import { Part } from "./Part";
import { Banner, Loading, nowOf, useReportFreshness } from "./shell";
import { datedText, unixMs } from "./time";
import { Card, EmptyState, Icon, PageHeader } from "./ui";
import { usePoll } from "./usePoll";
import { When } from "./When";

const MODELS_MS = 300_000;

function Note({ tone, children }: { tone: "warn" | "neutral"; children: ReactNode }) {
  return (
    <p className="ui-models-note" data-tone={tone} role="status">
      <Icon name={tone === "warn" ? "alert" : "info"} size={15} />
      <span>{children}</span>
    </p>
  );
}

function StatusNote({ status }: { status: ModelsSnapshot["status"] }) {
  switch (status) {
    case "ok":
      return null;
    case "off":
      return (
        <Note tone="neutral">
          No key for the source is configured in Slime Mold, so no scores or costs are fetched.
        </Note>
      );
    case "unread":
      return <Note tone="neutral">Nothing has been fetched from the source yet.</Note>;
    default:
      return (
        <Note tone="neutral">Slime Mold reports a status this page does not know: {status}.</Note>
      );
  }
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt>{label}</dt>
      <dd data-missing={value === NO_VALUE || undefined}>{value}</dd>
    </div>
  );
}

function Profile({ profile }: { profile: ModelProfile }) {
  return (
    <li>
      <span className="ui-models-name">{profile.model}</span>
      <dl>
        <Fact label="Effort" value={profile.effort ?? NO_VALUE} />
        <Fact label="Score" value={scoreText(profile.score)} />
        <Fact label="Cost per task" value={costPerTaskText(profile.costPerTaskUsd)} />
      </dl>
      {profile.beatenBy ? (
        <p className="ui-models-beaten" data-tone="warn">
          <Icon name="alert" size={13} />
          <span>{beatenText(profile, profile.beatenBy)}</span>
        </p>
      ) : null}
    </li>
  );
}

function LevelTable({ table }: { table: ModelTable }) {
  return (
    // biome-ignore lint/a11y/noNoninteractiveTabindex: a box that scrolls sideways needs keyboard focus
    <section className="ui-table-scroll" aria-label="Models by level and provider" tabIndex={0}>
      <table className="ui-models-table">
        <thead>
          <tr>
            <th scope="col">Level</th>
            {table.providers.map((provider) => (
              <th key={provider} scope="col">
                {provider}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {table.rows.map(({ level, cells }) => (
            <tr key={level}>
              <th scope="row">{level}</th>
              {cells.map(({ provider, profiles }) => (
                <td key={provider}>
                  {profiles.length === 0 ? (
                    <span className="ui-hidden">No model</span>
                  ) : (
                    <ul>
                      {profiles.map((profile) => (
                        <Profile key={profile.profile} profile={profile} />
                      ))}
                    </ul>
                  )}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

function Origin({ snapshot, now }: { snapshot: ModelsSnapshot; now: number }) {
  const { source, fetchedAt, indexVersion } = snapshot;
  const url = webUrl(source?.url ?? null);
  return (
    <div className="ui-models-origin">
      <p>
        <When
          before="Date of the values: "
          at={unixMs(fetchedAt)}
          now={now}
          format={datedText}
          unknown={NO_VALUE}
        />
        {" · Source: "}
        {source === null ? (
          NO_VALUE
        ) : url === null ? (
          source.name
        ) : (
          <a href={url} target="_blank" rel="noreferrer">
            {source.name}
            <Icon name="external" size={12} />
          </a>
        )}
        {` · Index version: ${indexVersion ?? NO_VALUE}`}
      </p>
      <p>
        Cost per task is the API price of one benchmark task, not what a subscription costs. The
        score is the source's intelligence score; higher is better.
      </p>
    </div>
  );
}

function ModelsCard({ snapshot, now }: { snapshot: ModelsSnapshot; now: number }) {
  const table = modelTable(snapshot.profiles);
  return (
    <Card title="Levels" icon="models" domain="models">
      <StatusNote status={snapshot.status} />
      {snapshot.problem === null ? null : <Note tone="warn">{snapshot.problem}</Note>}
      {table.rows.length === 0 ? (
        <EmptyState tick={false}>No model is set for any level.</EmptyState>
      ) : (
        <LevelTable table={table} />
      )}
      <Origin snapshot={snapshot} now={now} />
    </Card>
  );
}

export function Models({ models, now }: { models: ModelsResponse | null; now: number }) {
  return (
    <>
      <PageHeader
        title="Models"
        icon="models"
        domain="models"
        summary="Score and cost per task for each worker level and provider"
      />
      {models === null ? (
        <Loading name="Levels" icon="models" domain="models" />
      ) : models.off ? (
        <Card title="Levels" icon="models" domain="models">
          <EmptyState tick={false}>
            Models view is off. Set [models] enabled = true in config.toml to turn it on.
          </EmptyState>
        </Card>
      ) : (
        <Part part={models.models} now={now}>
          {(snapshot) => <ModelsCard snapshot={snapshot} now={now} />}
        </Part>
      )}
    </>
  );
}

export function ModelsView({ client, localNow }: { client: Client; localNow: number }) {
  const models = usePoll(client.models, MODELS_MS);
  useReportFreshness(MODELS_MS, models);
  return (
    <>
      <Banner errors={[models]} localNow={localNow} />
      <Models models={models.data} now={nowOf(models, localNow)} />
    </>
  );
}
