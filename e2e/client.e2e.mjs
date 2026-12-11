// Copyright Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0

// E2E suite for @aws/amazon-location-client, run the way customers use it: a
// browser page loads the bundle with a script tag and calls the
// `amazonLocationClient` global. scripts/run-e2e.sh installs Playwright in a
// temp directory, copies this file there, and sets BUNDLE_URL (a CDN URL) or
// BUNDLE_FILE (a bundle extracted from an `npm pack` tarball).

import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";

import { chromium, firefox, webkit } from "playwright";

const REGION = process.env.AWS_REGION ?? "us-east-1";
const BROWSER = process.env.BROWSER ?? "chromium";
const {
  BUNDLE_URL,
  BUNDLE_FILE,
  API_KEY,
  IDENTITY_POOL_ID,
  TRACKER_NAME,
  GEOFENCE_COLLECTION_NAME,
} = process.env;

// Positions are [longitude, latitude].
const DOWNTOWN_AUSTIN = [-97.7431, 30.2672];
const UT_AUSTIN_TOWER = [-97.7394, 30.2862];
const CHILIS_45TH_AND_LAMAR = [-97.7383, 30.3133]; // 4420 N Lamar Blvd

function requireEnv(name, value) {
  assert.ok(value, `${name} env var must be provided`);
}

let server;
let browser;
let page;

before(async () => {
  assert.ok(
    BUNDLE_URL || BUNDLE_FILE,
    "BUNDLE_URL or BUNDLE_FILE env var must be provided",
  );
  const bundle = BUNDLE_FILE ? await readFile(BUNDLE_FILE) : undefined;
  const src = BUNDLE_FILE ? "/amazonLocationClient.js" : BUNDLE_URL;
  const html = `<!doctype html><html><head><script src="${src}"></script></head><body></body></html>`;

  // Serve the page over http, bound to loopback only, so requests carry a
  // normal web origin, as they do on a customer's site.
  server = createServer((req, res) => {
    if (bundle && req.url === src) {
      res.writeHead(200, { "content-type": "application/javascript" });
      res.end(bundle);
    } else {
      res.writeHead(200, { "content-type": "text/html" });
      res.end(html);
    }
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));

  browser = await { chromium, firefox, webkit }[BROWSER].launch();
  page = await browser.newPage();
  await page.goto(`http://127.0.0.1:${server.address().port}/`);
  const loaded = await page.evaluate(
    () => typeof globalThis.amazonLocationClient,
  );
  assert.equal(
    loaded,
    "object",
    "expected the bundle to define the amazonLocationClient global",
  );
});

after(async () => {
  await browser?.close();
  server?.close();
});

test("withAPIKey → GetStyleDescriptor (Maps)", async () => {
  requireEnv("API_KEY", API_KEY);
  const layers = await page.evaluate(
    async ({ apiKey, region }) => {
      const { GeoMapsClient, maps, withAPIKey } =
        globalThis.amazonLocationClient;
      const client = new GeoMapsClient(
        withAPIKey(apiKey, region).getClientConfig(),
      );
      const res = await client.send(
        new maps.GetStyleDescriptorCommand({ Style: "Standard" }),
      );
      return JSON.parse(new TextDecoder().decode(res.Blob)).layers?.length ?? 0;
    },
    { apiKey: API_KEY, region: REGION },
  );
  assert.ok(layers > 0, "expected the style document to contain layers");
});

test("withAPIKey → Suggest (Places)", async () => {
  requireEnv("API_KEY", API_KEY);
  const count = await page.evaluate(
    async ({ apiKey, region, bias }) => {
      const { GeoPlacesClient, places, withAPIKey } =
        globalThis.amazonLocationClient;
      const client = new GeoPlacesClient(
        withAPIKey(apiKey, region).getClientConfig(),
      );
      const res = await client.send(
        new places.SuggestCommand({
          QueryText: "tacos",
          BiasPosition: bias,
          MaxResults: 5,
        }),
      );
      return res.ResultItems?.length ?? 0;
    },
    { apiKey: API_KEY, region: REGION, bias: DOWNTOWN_AUSTIN },
  );
  assert.ok(
    count > 0,
    "expected Suggest to return at least one result for tacos in Austin",
  );
});

test("withAPIKey → CalculateRoutes (Routes)", async () => {
  requireEnv("API_KEY", API_KEY);
  const count = await page.evaluate(
    async ({ apiKey, region, origin, destination }) => {
      const { GeoRoutesClient, routes, withAPIKey } =
        globalThis.amazonLocationClient;
      const client = new GeoRoutesClient(
        withAPIKey(apiKey, region).getClientConfig(),
      );
      const res = await client.send(
        new routes.CalculateRoutesCommand({
          Origin: origin,
          Destination: destination,
          TravelMode: "Car",
        }),
      );
      return res.Routes?.length ?? 0;
    },
    {
      apiKey: API_KEY,
      region: REGION,
      origin: UT_AUSTIN_TOWER,
      destination: CHILIS_45TH_AND_LAMAR,
    },
  );
  assert.ok(count > 0, "expected CalculateRoutes to return at least one route");
});

test("withIdentityPoolId → ListDevicePositions (Tracking)", async () => {
  requireEnv("IDENTITY_POOL_ID", IDENTITY_POOL_ID);
  requireEnv("TRACKER_NAME", TRACKER_NAME);
  const isArray = await page.evaluate(
    async ({ poolId, trackerName }) => {
      const { LocationClient, ListDevicePositionsCommand, withIdentityPoolId } =
        globalThis.amazonLocationClient;
      const auth = await withIdentityPoolId(poolId);
      const client = new LocationClient(auth.getClientConfig());
      const res = await client.send(
        new ListDevicePositionsCommand({ TrackerName: trackerName }),
      );
      return Array.isArray(res.Entries);
    },
    { poolId: IDENTITY_POOL_ID, trackerName: TRACKER_NAME },
  );
  assert.ok(isArray, "expected ListDevicePositions to return Entries array");
});

test("withIdentityPoolId → ListGeofences (Geofences)", async () => {
  requireEnv("IDENTITY_POOL_ID", IDENTITY_POOL_ID);
  requireEnv("GEOFENCE_COLLECTION_NAME", GEOFENCE_COLLECTION_NAME);
  const isArray = await page.evaluate(
    async ({ poolId, collectionName }) => {
      const { LocationClient, ListGeofencesCommand, withIdentityPoolId } =
        globalThis.amazonLocationClient;
      const auth = await withIdentityPoolId(poolId);
      const client = new LocationClient(auth.getClientConfig());
      const res = await client.send(
        new ListGeofencesCommand({ CollectionName: collectionName }),
      );
      return Array.isArray(res.Entries);
    },
    { poolId: IDENTITY_POOL_ID, collectionName: GEOFENCE_COLLECTION_NAME },
  );
  assert.ok(isArray, "expected ListGeofences to return Entries array");
});
