import packageJson from "../package.json" with { type: "json" };

// The peers are optional, so npm only installs them for Lara-JS's own
// development through devDependencies. Both lists must carry the same ranges.
test("every peer dependency is a dev dependency with the same range", () => {
  expect(packageJson.devDependencies).toMatchObject(packageJson.peerDependencies);
});
