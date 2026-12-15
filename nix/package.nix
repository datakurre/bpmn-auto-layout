{
  lib,
  buildNpmPackage,
}:

let
  packageJson = builtins.fromJSON (builtins.readFile ../package.json);
in
buildNpmPackage {
  pname = packageJson.name;
  version = packageJson.version;

  src = ../.;

  npmDepsHash = "sha256-5v5KRdoUHuCPRd8UxtmT69mBFO5pcBF5aey4+CzgD14=";

  npmBuildScript = "build";

  meta = {
    description = packageJson.description;
    license = lib.licenses.mit;
    mainProgram = "bpmn-auto-layout";
  };
}
