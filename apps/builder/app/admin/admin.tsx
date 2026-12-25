import { Form, Link, useNavigation } from "@remix-run/react";
import {
  Box,
  Button,
  cssVar,
  Flex,
  InputField,
  Text,
  theme,
} from "@webstudio-is/design-system";
import type {
  AdminPlan,
  AdminResult,
  AdminUser,
} from "~/services/admin.server";
import { dashboardPath } from "~/shared/router-utils";
import { MarketplaceReview } from "./marketplace-review";
import { AssetTrash } from "~/shared/trash/asset-trash";
import { ProjectTrash } from "~/shared/trash/project-trash";

const cellStyle = {
  padding: theme.spacing[5],
  textAlign: "left",
  borderBottom: `1px solid ${cssVar("--border-default")}`,
} as const;

const PlanSelect = ({
  plans,
  current,
}: {
  plans: AdminPlan[];
  current?: Pick<AdminUser, "planId" | "planName">;
}) => {
  const isAssignable =
    current === undefined || plans.some(({ id }) => id === current.planId);
  return (
    <select
      name="planId"
      aria-label="Plan"
      required
      defaultValue={isAssignable ? (current?.planId ?? plans[0]?.id) : ""}
    >
      {isAssignable === false && (
        <option value="" disabled>
          {current?.planName}
        </option>
      )}
      {plans.map(({ id, name }) => (
        <option key={id} value={id}>
          {name}
        </option>
      ))}
    </select>
  );
};

const UserRow = ({
  user,
  plans,
  isBusy,
}: {
  user: AdminUser;
  plans: AdminPlan[];
  isBusy: boolean;
}) => (
  <tr>
    <td style={cellStyle}>{user.email}</td>
    <td style={cellStyle}>{user.status}</td>
    <td style={cellStyle}>{user.provider}</td>
    <td style={cellStyle}>{new Date(user.createdAt).toLocaleDateString()}</td>
    <td style={cellStyle}>{user.projectCount}</td>
    <td style={cellStyle}>
      {user.status === "admin" ? (
        user.planName
      ) : (
        <Form method="post" key={user.planId}>
          <input type="hidden" name="userId" value={user.id} />
          <Flex gap="1" align="center">
            <PlanSelect plans={plans} current={user} />
            <Button
              type="submit"
              color="ghost"
              name="intent"
              value="change-plan"
              disabled={isBusy}
            >
              Change
            </Button>
          </Flex>
        </Form>
      )}
    </td>
    <td style={cellStyle}>
      {user.status !== "admin" && (
        <Form method="post">
          <input type="hidden" name="userId" value={user.id} />
          <Flex gap="1">
            {user.status !== "disabled" && (
              <Button
                type="submit"
                color="ghost"
                name="intent"
                value="send-link"
                disabled={isBusy}
              >
                Send password link
              </Button>
            )}
            <Button
              type="submit"
              color="ghost"
              name="intent"
              value={user.status === "disabled" ? "enable" : "disable"}
              disabled={isBusy}
            >
              {user.status === "disabled" ? "Enable" : "Disable"}
            </Button>
          </Flex>
        </Form>
      )}
    </td>
  </tr>
);

const getFeatureLabel = (key: string) => {
  const words = key.replace(/[A-Z]/g, (letter) => ` ${letter.toLowerCase()}`);
  return words.charAt(0).toUpperCase() + words.slice(1);
};

const PlanForm = ({ plan, isBusy }: { plan: AdminPlan; isBusy: boolean }) => (
  <Form method="post" key={JSON.stringify(plan.features)}>
    <input type="hidden" name="planId" value={plan.id} />
    <Flex direction="column" gap="2" css={{ width: theme.spacing[34] }}>
      <Text variant="titles" as="h3">
        {plan.name}
      </Text>
      {Object.entries(plan.features).map(([key, value]) => (
        <label key={key}>
          <Flex justify="between" align="center" gap="2">
            <Text>{getFeatureLabel(key)}</Text>
            {typeof value === "boolean" ? (
              <input type="checkbox" name={key} defaultChecked={value} />
            ) : (
              <input
                type="number"
                name={key}
                min={0}
                step={1}
                required
                defaultValue={value}
                style={{ width: 80 }}
              />
            )}
          </Flex>
        </label>
      ))}
      <Button type="submit" name="intent" value="save-plan" disabled={isBusy}>
        Save {plan.name}
      </Button>
    </Flex>
  </Form>
);

export const Admin = ({
  users,
  plans,
  isSignupOpen,
  isMailEnabled,
  errorMessage,
  result,
}: {
  users: AdminUser[];
  plans: AdminPlan[];
  isSignupOpen: boolean;
  isMailEnabled: boolean;
  errorMessage?: string;
  result?: AdminResult;
}) => {
  const isBusy = useNavigation().state !== "idle";
  return (
    <Flex
      direction="column"
      gap="6"
      css={{
        minHeight: "100vh",
        padding: theme.spacing[13],
        color: cssVar("--foreground-primary"),
        background: cssVar("--background-primary"),
      }}
    >
      <Link to={dashboardPath()}>Back to the dashboard</Link>
      <Text variant="brandSectionTitle" as="h1">
        Users and plans
      </Text>
      <Text>
        {isSignupOpen
          ? "Sign-ups are open: anyone can create a Free account."
          : "Sign-ups are closed: only invited users can log in."}
        {isMailEnabled === false &&
          " SMTP is not configured: links are shown here instead of being sent."}
      </Text>
      {errorMessage !== undefined && (
        <Text color="destructive" role="alert">
          {errorMessage}
        </Text>
      )}
      {result !== undefined && (
        <Flex direction="column" gap="1" role="status">
          <Text>{result.message}</Text>
          {result.link !== undefined && (
            <InputField
              readOnly
              aria-label="Password link"
              value={result.link}
              onFocus={(event) => (event.target as HTMLInputElement).select()}
            />
          )}
        </Flex>
      )}

      <Form method="post">
        <Flex gap="2" align="center">
          <InputField
            name="email"
            type="email"
            required
            aria-label="Email"
            placeholder="Email"
          />
          <PlanSelect plans={plans} />
          <Button type="submit" name="intent" value="invite" disabled={isBusy}>
            Invite
          </Button>
        </Flex>
      </Form>

      <table style={{ borderCollapse: "collapse" }}>
        <thead>
          <tr>
            {[
              "Email",
              "Status",
              "Login",
              "Created",
              "Projects",
              "Plan",
              "Access",
            ].map((title) => (
              <th key={title} style={cellStyle}>
                {title}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {users.map((user) => (
            <UserRow key={user.id} user={user} plans={plans} isBusy={isBusy} />
          ))}
        </tbody>
      </table>

      <Text variant="titles" as="h2">
        Plans
      </Text>
      <Flex gap="6" wrap="wrap">
        {plans.map((plan) => (
          <PlanForm key={plan.id} plan={plan} isBusy={isBusy} />
        ))}
      </Flex>

      <Text variant="titles" as="h2">
        Marketplace
      </Text>
      <Box css={{ maxWidth: 960 }}>
        <MarketplaceReview />
      </Box>

      <Text variant="titles" as="h2">
        Deleted projects
      </Text>
      <Box css={{ maxWidth: 960 }}>
        <ProjectTrash scope="instance" />
      </Box>

      <Text variant="titles" as="h2">
        Deleted assets
      </Text>
      <Box css={{ maxWidth: 960 }}>
        <AssetTrash scope={{ type: "instance" }} />
      </Box>
    </Flex>
  );
};
