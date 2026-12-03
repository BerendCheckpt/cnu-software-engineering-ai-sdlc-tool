/** The quality stages in order: linters first, SonarQube only once they are clean (ADR 0014). */
export const STAGES = ["lint", "sonar"] as const;
