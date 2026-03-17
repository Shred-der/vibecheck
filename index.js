import express from "express";
import dotenv from "dotenv";
import axios from "axios";

dotenv.config();

const app = express();
const PORT = process.env.PORT || 3000;

// --- Middleware ---
app.use(express.static("public"));
app.use(express.urlencoded({ extended: true }));
app.set("view engine", "ejs");

// --- Spotify Token Helper ---
async function getSpotifyToken() {
  const credentials = Buffer.from(
    `${process.env.SPOTIFY_CLIENT_ID}:${process.env.SPOTIFY_CLIENT_SECRET}`
  ).toString("base64");

  const res = await axios.post(
    "https://accounts.spotify.com/api/token",
    "grant_type=client_credentials",
    {
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        Authorization: `Basic ${credentials}`,
      },
    }
  );

  return res.data.access_token;
}

// --- Spotify Track Enricher ---
async function enrichWithSpotify(trackName, artistName, token) {
  const query = encodeURIComponent(`track:${trackName} artist:${artistName}`);

  const res = await axios.get(
    `https://api.spotify.com/v1/search?q=${query}&type=track&limit=1`,
    { headers: { Authorization: `Bearer ${token}` } }
  );

  const track = res.data.tracks?.items[0];
  if (!track) return null;

  return {
    name: track.name,
    artist: track.artists[0].name,
    image: track.album.images[0]?.url || null,
    preview_url: track.preview_url,
    spotify_url: track.external_urls.spotify,
  };
}

// --- Routes ---

// Homepage — renders index + geo charts
app.get("/", async (req, res) => {
  try {
    const apiKey = process.env.LASTFM_API_KEY;
    const token = await getSpotifyToken();
    const countries = ["nigeria", "united states", "united kingdom"];

    const chartPromises = countries.map((country) =>
      axios.get("https://ws.audioscrobbler.com/2.0/", {
        params: {
          method: "geo.getTopTracks",
          country,
          api_key: apiKey,
          format: "json",
          limit: 10,
        },
      })
    );

    const [nigeria, us, uk] = await Promise.all(chartPromises);

    async function enrichChart(chartRes) {
      const tracks = chartRes.data.tracks?.track || [];
      const enriched = await Promise.all(
        tracks.map((t) => enrichWithSpotify(t.name, t.artist.name, token))
      );
      return enriched.filter(Boolean);
    }

    const [nigeriaChart, usChart, ukChart] = await Promise.all([
      enrichChart(nigeria),
      enrichChart(us),
      enrichChart(uk),
    ]);

    res.render("index", {
      charts: {
        nigeria: nigeriaChart,
        us: usChart,
        uk: ukChart,
      },
      showNav: false,
    });
  } catch (err) {
    console.error(err);
    res.render("error", { message: "Failed to load charts." });
  }
});

// Search — returns list of matching tracks for user to pick
app.get("/search", async (req, res) => {
  const query = req.query.q;
  if (!query) return res.redirect("/");

  try {
    const apiKey = process.env.LASTFM_API_KEY;

    const response = await axios.get("https://ws.audioscrobbler.com/2.0/", {
      params: {
        method: "track.search",
        track: query,
        api_key: apiKey,
        format: "json",
        limit: 10,
      },
    });

    const tracks = response.data.results?.trackmatches?.track || [];

    res.render("search", { tracks, query, showNav: true });
  } catch (err) {
    console.error(err);
    res.render("error", { message: "Search failed. Try again." });
  }
});

// Recommend — gets similar tracks + enriches with Spotify
app.get("/recommend", async (req, res) => {
  const { track, artist } = req.query;
  if (!track || !artist) return res.redirect("/");

  try {
    const apiKey = process.env.LASTFM_API_KEY;
    const token = await getSpotifyToken();

    const response = await axios.get("https://ws.audioscrobbler.com/2.0/", {
      params: {
        method: "track.getSimilar",
        track,
        artist,
        api_key: apiKey,
        format: "json",
        limit: 20,
      },
    });

    const similar = response.data.similartracks?.track || [];

    const enriched = await Promise.all(
      similar.map((t) => enrichWithSpotify(t.name, t.artist.name, token))
    );

    const recommendations = enriched.filter(Boolean);

    res.render("recommend", { tracks: recommendations, query: `${track} by ${artist}`, showNav: true });
  } catch (err) {
    console.error(err);
    res.render("error", { message: "Could not find recommendations.", showNav: true });
  }
});

// --- Start Server ---
app.listen(PORT, () => {
  console.log(`VibeCheck running on http://localhost:${PORT}`);
});