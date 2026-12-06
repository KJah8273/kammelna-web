using System;
using System.Collections.Generic;
using System.IO;
using System.Reflection;
using System.Text;
using UnityEditor;
using UnityEngine;

namespace Kammelna.EditorTools
{
    /// <summary>
    /// Deterministic engine and asset tests.  Run headlessly with:
    ///   Unity.exe -batchmode -quit -projectPath ... -executeMethod
    ///   Kammelna.EditorTools.KammelnaTests.RunBatch
    /// The report is written to the project's BuildReports/test-report.json.
    /// </summary>
    public static class KammelnaTests
    {
        private sealed class TestResult
        {
            public string Name;
            public bool Passed;
            public string Detail;
        }

        private static readonly List<TestResult> Results = new List<TestResult>();
        private static int _checks;
        private static int _failures;

        [MenuItem("Kammelna/Run Deterministic Tests")]
        public static void RunBatch()
        {
            Results.Clear();
            _checks = 0;
            _failures = 0;

            try { TestTables(); } catch (Exception e) { Fail("TestTables", e); }
            try { TestAuctionMasks(); } catch (Exception e) { Fail("TestAuctionMasks", e); }
            try { TestRecoveredHokomAuction(); } catch (Exception e) { Fail("TestRecoveredHokomAuction", e); }
            try { TestProjects(); } catch (Exception e) { Fail("TestProjects", e); }
            try { TestDeclarations(); } catch (Exception e) { Fail("TestDeclarations", e); }
            try { TestScoring(); } catch (Exception e) { Fail("TestScoring", e); }
            try { TestSaveRoundTrip(); } catch (Exception e) { Fail("TestSaveRoundTrip", e); }
            try { TestSavePhases(); } catch (Exception e) { Fail("TestSavePhases", e); }
            try { TestInvalidSaves(); } catch (Exception e) { Fail("TestInvalidSaves", e); }
            try { TestReportStatus(); } catch (Exception e) { Fail("TestReportStatus", e); }
            try { TestArabic(); } catch (Exception e) { Fail("TestArabic", e); }
            try { TestAssets(); } catch (Exception e) { Fail("TestAssets", e); }
            try { TestFullGames(); } catch (Exception e) { Fail("TestFullGames", e); }

            string root = Path.GetFullPath(Path.Combine(Application.dataPath, "..", "BuildReports"));
            Directory.CreateDirectory(root);
            File.WriteAllText(Path.Combine(root, "test-report.json"), BuildJson(), new UTF8Encoding(false));
            File.WriteAllText(Path.Combine(root, "test-report.txt"), BuildText(), new UTF8Encoding(false));

            Debug.Log("KAMMELNA_TESTS checks=" + _checks + " failures=" + _failures);
            if (_failures > 0)
                throw new Exception("Kammelna tests failed: " + _failures + "/" + _checks);
            Debug.Log("KAMMELNA_TESTS_OK");
        }

        // ------------------------------------------------------------------
        private static void TestTables()
        {
            Begin("Native-verified rank and point fixtures");
            Check("winning score", BalootEngine.WinningScore == 152, "" + BalootEngine.WinningScore);
            Check("normal rank 7", BalootEngine.RankValue(5, BalootEngine.ModeSun) == 1, "");
            Check("normal rank 10", BalootEngine.RankValue(8, BalootEngine.ModeSun) == 7, "");
            Check("normal rank ace", BalootEngine.RankValue(12, BalootEngine.ModeSun) == 8, "");
            Check("hokom rank 9", BalootEngine.RankValue(7, BalootEngine.ModeHokom) == 15, "");
            Check("hokom rank jack", BalootEngine.RankValue(9, BalootEngine.ModeHokom) == 16, "");
            Check("hokom rank ace", BalootEngine.RankValue(12, BalootEngine.ModeHokom) == 14, "");
            Check("sun ten points", BalootEngine.CardPoints(8, BalootEngine.ModeSun) == 10, "");
            Check("sun ace points", BalootEngine.CardPoints(12, BalootEngine.ModeSun) == 11, "");
            Check("hokom seven points", BalootEngine.CardPoints(5, BalootEngine.ModeHokom) == 0, "");
            Check("hokom nine points", BalootEngine.CardPoints(7, BalootEngine.ModeHokom) == 14, "");
            Check("hokom jack points", BalootEngine.CardPoints(9, BalootEngine.ModeHokom) == 20, "");
            Check("hokom ace points", BalootEngine.CardPoints(12, BalootEngine.ModeHokom) == 11, "");
            Check("teams", BalootEngine.TeamOf(0) == 0 && BalootEngine.TeamOf(2) == 0 &&
                           BalootEngine.TeamOf(1) == 1 && BalootEngine.TeamOf(3) == 1, "");
            Check("seat order", BalootEngine.NextSeat(3) == 0, "");
            Check("valid card domain", BalootEngine.ValidCard(12 + 13 * 3) &&
                                     !BalootEngine.ValidCard(4) && !BalootEngine.ValidCard(52), "");
            EndPass("port values match fixtures verified from the original 3.10.1 ARM64 library");
        }

        private static void TestAuctionMasks()
        {
            Begin("Auction masks and two-pass redeal");
            BalootEngine e = new BalootEngine(42, 0);
            Check("first phase", e.Phase == BalootEngine.PhaseBidding, "" + e.Phase);
            Check("sun available", (e.BidMask() & (1 << BalootEngine.BidSun)) != 0, "" + e.BidMask());
            Check("hokom available", (e.BidMask() & (1 << BalootEngine.BidHokom)) != 0, "" + e.BidMask());
            Check("pass available", (e.BidMask() & (1 << BalootEngine.BidPass)) != 0, "" + e.BidMask());
            int firstFloorSuit = BalootEngine.SuitOf(e.FloorCard);
            Check("first round hokom limited to floor suit", e.BidSuitMask() == (1 << firstFloorSuit),
                "" + e.BidSuitMask());

            BalootEngine adjacent = new BalootEngine(43, 0);
            Check("opening ashkal blocked", (adjacent.BidMask() & 8) == 0, "" + adjacent.BidMask());
            adjacent.Bid(BalootEngine.BidPass, -1);
            adjacent.Bid(BalootEngine.BidPass, -1);
            Check("ashkal only next to dealer", (adjacent.BidMask() & 8) != 0, "" + adjacent.BidMask());

            BalootEngine f = new BalootEngine(44, 0);
            for (int i = 0; i < 4; i++)
                Check("pass " + i, f.Bid(BalootEngine.BidPass, -1), "");
            Check("second bidding round", f.BidRound == 2, "" + f.BidRound);
            Check("ashkal gone in second round", (f.BidMask() & 8) == 0, "" + f.BidMask());
            int floorSuit = BalootEngine.SuitOf(f.FloorCard);
            Check("floor suit excluded", (f.BidSuitMask() & (1 << floorSuit)) == 0, "" + f.BidSuitMask());
            Check("invalid floor suit rejected", !f.Bid(BalootEngine.BidHokom, floorSuit), "");

            int dealer = f.Dealer;
            int round = f.RoundNumber;
            for (int i = 0; i < 4; i++) f.Bid(BalootEngine.BidPass, -1);
            Check("failed auction redeals", f.Dealer != dealer, "");
            Check("aborted deal does not advance round", f.RoundNumber == round, "" + f.RoundNumber);
            Check("redeal valid", f.Validate(), "");
            EndPass("first/second round masks behave as reconstructed");
        }

        private static void TestProjects()
        {
            Begin("Project discovery and scoring");
            var pp = typeof(BalootEngine).GetMethod("DiscoverProjects",
                BindingFlags.Instance | BindingFlags.NonPublic);
            if (pp == null) { Fail("TestProjects", new Exception("DiscoverProjects not found")); return; }

            BalootEngine e = new BalootEngine(5, 0);
            var s = e.S;

            SetHand(s, 0, new[]
            {
                Card(0, 5), Card(0, 6), Card(0, 7)
            });
            s.mode = BalootEngine.ModeSun;
            ResetProjects(s);
            pp.Invoke(e, new object[] { 0 });
            Check("three-card run raw", s.projectraw[0] == 20, "" + s.projectraw[0]);
            Check("three-card run score", s.projectscore[0] == 4, "" + s.projectscore[0]);

            SetHand(s, 0, new[]
            {
                Card(0, 8), Card(1, 8), Card(2, 8), Card(3, 8)
            });
            s.mode = BalootEngine.ModeSun;
            ResetProjects(s);
            pp.Invoke(e, new object[] { 0 });
            Check("four tens raw", s.projectraw[0] == 100, "" + s.projectraw[0]);
            Check("four tens sun score", s.projectscore[0] == 20, "" + s.projectscore[0]);

            s.mode = BalootEngine.ModeHokom;
            ResetProjects(s);
            pp.Invoke(e, new object[] { 0 });
            Check("four tens hokom score", s.projectscore[0] == 10, "" + s.projectscore[0]);

            SetHand(s, 0, new[]
            {
                Card(0, 12), Card(1, 12), Card(2, 12), Card(3, 12)
            });
            s.mode = BalootEngine.ModeSun;
            ResetProjects(s);
            pp.Invoke(e, new object[] { 0 });
            Check("four aces raw", s.projectraw[0] == 400, "" + s.projectraw[0]);
            Check("four aces sun score", s.projectscore[0] == 40, "" + s.projectscore[0]);
            EndPass("runs, quartets and Sun/Hokom divisors match reconstruction");
        }

        private static void TestRecoveredHokomAuction()
        {
            Begin("Recovered second-round Hokom predicates");
            BalootEngine e = new BalootEngine(472, -1);
            for (int i = 0; i < 4; i++) e.Bid(BalootEngine.BidPass, -1);
            // Focused decision fixtures; these replace the bidding hand only.
            // They are not complete saved-deal fixtures and do not call Validate.
            var s = e.S;
            s.floor = Card(1, 5);
            SetHand(s, s.turn, new[] { Card(0, 12), Card(0, 9), Card(0, 7), Card(2, 5), Card(3, 5) });
            Check("ace jack nine does not need off-suit points", e.BotSuit() == 0 && e.BotBid() == BalootEngine.BidHokom,
                "suit=" + e.BotSuit() + " bid=" + e.BotBid());

            SetHand(s, s.turn, new[] { Card(0, 9), Card(0, 10), Card(0, 11), Card(1, 12), Card(3, 12) });
            Check("three-card product requires ace in candidate suit", e.BotSuit() == 0 && e.BotBid() == BalootEngine.BidPass,
                "suit=" + e.BotSuit() + " bid=" + e.BotBid());

            SetHand(s, s.turn, new[] { Card(0, 5), Card(0, 6), Card(0, 7), Card(0, 11), Card(3, 5) });
            Check("four-card nine fallback retained", e.BotBid() == BalootEngine.BidHokom, "" + e.BotBid());

            SetHand(s, s.turn, new[] { Card(0, 5), Card(0, 6), Card(0, 7), Card(0, 10), Card(0, 11) });
            Check("four-card fallback does not silently expand to five", e.BotBid() == BalootEngine.BidPass, "" + e.BotBid());
            EndPass("fixtures follow readable ace/product/card-count branches in recovered CheckIfAiCouldBuyHokom2");
        }

        private static void TestDeclarations()
        {
            Begin("Baloot declaration");
            BalootEngine e = new BalootEngine(6, 0);
            var s = e.S;
            for (int p = 0; p < 4; p++) { s.count[p] = 0; for (int i = 0; i < 8; i++) s.hand[p * 8 + i] = -1; }
            SetHand(s, 0, new[] { Card(1, 11), Card(1, 10) }); // king + queen of hearts
            s.mode = BalootEngine.ModeHokom;
            s.trump = 1;
            s.dealer = 3;
            ResetProjects(s);
            var decl = typeof(BalootEngine).GetMethod("Declarations",
                BindingFlags.Instance | BindingFlags.NonPublic);
            if (decl == null) { Fail("TestDeclarations", new Exception("Declarations not found")); return; }
            decl.Invoke(e, null);
            Check("baloot owner", s.balootplayer == 0, "" + s.balootplayer);
            Check("baloot not yet awarded", s.balootawarded == 0, "" + s.balootawarded);

            // These two declarations do not share cards: four kings versus
            // spades 7/8/9/10/J. Section 5-2 gives the five-card run priority.
            SetHand(s, 0, new[] { Card(0, 11), Card(1, 11), Card(2, 11), Card(3, 11) });
            SetHand(s, 1, new[] { Card(0, 5), Card(0, 6), Card(0, 7), Card(0, 8), Card(0, 9) });
            foreach (int mode in new[] { BalootEngine.ModeSun, BalootEngine.ModeHokom })
            {
                s.mode = mode;
                s.trump = mode == BalootEngine.ModeHokom ? 3 : -1;
                decl.Invoke(e, null);
                Check("sequence 100 wins declaration in mode " + mode,
                    s.projectscore[0] == 0 && s.projectscore[1] == (mode == BalootEngine.ModeHokom ? 10 : 20),
                    s.projectscore[0] + ":" + s.projectscore[1]);
            }
            EndPass("baloot ownership and sequence-versus-quartet declaration priority");
        }

        private static void TestScoring()
        {
            Begin("Round scoring arithmetic");
            var finish = typeof(BalootEngine).GetMethod("FinishRound",
                BindingFlags.Instance | BindingFlags.NonPublic);
            var even = typeof(BalootEngine).GetMethod("RoundEven",
                BindingFlags.Static | BindingFlags.NonPublic);
            if (finish == null || even == null) { Fail("TestScoring", new Exception("scoring method missing")); return; }

            Check("banker 8/5", (int)even.Invoke(null, new object[] { 8, 5 }) == 2, "");
            Check("banker 13/10", (int)even.Invoke(null, new object[] { 13, 10 }) == 1, "");

            BalootEngine e = new BalootEngine(7, 0);
            var s = e.S;
            s.mode = BalootEngine.ModeSun;
            s.bidder = 0;
            s.points[0] = 70; s.points[1] = 60;
            s.taken[0] = 4; s.taken[1] = 4;
            s.tricks = 8;
            ResetProjects(s);
            s.balootplayer = -1; s.balootplayed = 0; s.balootawarded = 0;
            finish.Invoke(e, null);
            Check("sun round phase", s.phase == BalootEngine.PhaseRoundReview, "" + s.phase);
            Check("sun 70/60 round score", s.roundscore[0] == 14 && s.roundscore[1] == 12,
                s.roundscore[0] + ":" + s.roundscore[1]);
            Check("sun total preserved", s.score[0] == 14 && s.score[1] == 12,
                s.score[0] + ":" + s.score[1]);

            s.mode = BalootEngine.ModeSun;
            s.bidder = 0;
            s.score[0] = s.score[1] = 0;
            s.roundscore[0] = s.roundscore[1] = 0;
            s.points[0] = 130; s.points[1] = 0;
            s.taken[0] = 8; s.taken[1] = 0;
            ResetProjects(s);
            s.balootplayer = -1; s.balootplayed = 0; s.balootawarded = 0;
            finish.Invoke(e, null);
            Check("sun kaboot", s.roundscore[0] == 44, "" + s.roundscore[0]);

            s.mode = BalootEngine.ModeHokom;
            s.bidder = 0;
            s.score[0] = s.score[1] = 0;
            s.roundscore[0] = s.roundscore[1] = 0;
            s.points[0] = 81; s.points[1] = 81;
            s.taken[0] = 4; s.taken[1] = 4;
            ResetProjects(s);
            s.balootplayer = 0; s.balootplayed = 3; s.balootawarded = 0;
            finish.Invoke(e, null);
            Check("hokom baloot round score", s.roundscore[0] == 10 && s.roundscore[1] == 8,
                s.roundscore[0] + ":" + s.roundscore[1]);
            Check("baloot awarded flag", s.balootawarded == 1, "" + s.balootawarded);

            foreach (int mode in new[] { BalootEngine.ModeSun, BalootEngine.ModeAshkal })
            {
                s.mode = mode;
                s.bidder = 0;
                s.score[0] = s.score[1] = 0;
                s.points[0] = 70; s.points[1] = 60;
                s.taken[0] = s.taken[1] = 4;
                ResetProjects(s);
                s.projectraw[0] = 400;
                s.projectscore[0] = 40;
                s.balootplayer = -1; s.balootplayed = s.balootawarded = 0;
                finish.Invoke(e, null);
                Check("four aces adds 40 not 80 in mode " + mode,
                    s.roundscore[0] == 54 && s.roundscore[1] == 12,
                    s.roundscore[0] + ":" + s.roundscore[1]);
            }

            s.mode = BalootEngine.ModeHokom;
            s.bidder = 0;
            s.score[0] = s.score[1] = 0;
            s.points[0] = 162; s.points[1] = 0;
            s.taken[0] = 8; s.taken[1] = 0;
            ResetProjects(s);
            s.balootplayer = 0; s.balootplayed = 3; s.balootawarded = 0;
            finish.Invoke(e, null);
            Check("hokom kaboot retains baloot", s.roundscore[0] == 27 && s.roundscore[1] == 0,
                s.roundscore[0] + ":" + s.roundscore[1]);
            EndPass("Sun, Hokom, four-aces declaration, kaboot and baloot arithmetic");
        }

        private static void TestSaveRoundTrip()
        {
            Begin("Save/load round trip");
            BalootEngine e = new BalootEngine(123, 0);
            Check("human bids sun", e.Bid(BalootEngine.BidSun, -1), "");
            for (int i = 0; i < 9; i++)
            {
                if (e.Phase == BalootEngine.PhasePlaying && e.Turn == e.HumanSeat)
                {
                    int card = e.BotCard();
                    Check("human play " + i, card >= 0 && e.PlayCard(card), "");
                }
                else
                {
                    e.Advance();
                }
            }
            string save = e.SaveToString();
            Check("save non-empty", !string.IsNullOrEmpty(save), "");
            BalootEngine loaded = BalootEngine.FromSaveString(save);
            Check("load succeeds", loaded != null, "");
            if (loaded != null)
            {
                Check("load validates", loaded.Validate(), "");
                Check("round-trip stable", loaded.SaveToString() == save, "");
                Check("loaded phase", loaded.Phase == e.Phase, "");
                Check("loaded revision", loaded.Revision == e.Revision, "");
            }
            Check("garbage rejected", BalootEngine.FromSaveString("not-a-save") == null, "");
            Check("truncated rejected", BalootEngine.FromSaveString(save.Substring(0, Math.Max(4, save.Length - 12))) == null, "");
            Check("null rejected", BalootEngine.FromSaveString(null) == null, "");
            EndPass("checksummed save survives reload and rejects corruption");
        }

        private static void TestSavePhases()
        {
            Begin("Save restoration through every deal phase");
            foreach (int mode in new[] { BalootEngine.ModeSun, BalootEngine.ModeHokom, BalootEngine.ModeAshkal })
            {
                BalootEngine e = new BalootEngine(884 + mode, -1);
                Check("bidding restore mode " + mode, BalootEngine.FromSaveString(e.SaveToString()) != null, "");
                if (mode == BalootEngine.ModeAshkal)
                {
                    e.Bid(BalootEngine.BidPass, -1);
                    e.Bid(BalootEngine.BidPass, -1);
                }
                Check("contract accepted mode " + mode, e.Bid(mode,
                    mode == BalootEngine.ModeHokom ? BalootEngine.SuitOf(e.FloorCard) : -1), "");
                int steps = 0;
                bool sawTrickReview = false;
                while (e.Phase != BalootEngine.PhaseRoundReview && steps < 50)
                {
                    Check("valid transition mode " + mode + " step " + steps, e.Validate(), e.DebugSummary());
                    string save = e.SaveToString();
                    BalootEngine restored = BalootEngine.FromSaveString(save);
                    Check("restore transition mode " + mode + " step " + steps,
                        restored != null && restored.SaveToString() == save, "");
                    if (e.Phase == BalootEngine.PhaseTrickReview) sawTrickReview = true;
                    if (!e.Advance()) throw new Exception("all-bot deal stalled: " + e.DebugSummary());
                    steps++;
                }
                Check("deal completed mode " + mode, e.Phase == BalootEngine.PhaseRoundReview && sawTrickReview, "");
                Check("round review validates mode " + mode, e.Validate(), e.DebugSummary());
                Check("round review restores mode " + mode, BalootEngine.FromSaveString(e.SaveToString()) != null, "");
            }
            EndPass("Sun, Hokom and Ashkal survive save/load during bidding, play, trick review and round review");
        }

        private static void TestInvalidSaves()
        {
            Begin("Invalid state cannot be restored");
            BalootEngine e = new BalootEngine(902, -1);
            string bidding = e.SaveToString();
            RejectState("zero random state", bidding, s => s.rng = 0);
            RejectState("bidding with contract", bidding, s => s.mode = BalootEngine.ModeSun);
            RejectState("wrong bidding turn", bidding, s => s.turn = BalootEngine.NextSeat(s.turn));
            RejectState("invalid remaining deck", bidding, s => s.deck[31] = s.deck[30]);
            RejectState("negative score", bidding, s => s.score[0] = -1);

            e.Bid(BalootEngine.BidHokom, BalootEngine.SuitOf(e.FloorCard));
            string playing = e.SaveToString();
            RejectState("invalid trump", playing, s => s.trump = 4);
            RejectState("premature trick review", playing, s => s.phase = BalootEngine.PhaseTrickReview);
            RejectState("full trick in playing phase", playing, s => s.nt = 4);
            RejectState("wrong leading turn", playing, s => s.turn = BalootEngine.NextSeat(s.turn));
            RejectState("unknown baloot owner", playing, s => s.balootplayer = 4);

            e.Advance();
            e.Advance();
            string partialTrick = e.SaveToString();
            RejectState("invalid trick card", partialTrick, s => s.trick[0] = -1);
            RejectState("duplicate trick card", partialTrick, s => s.trick[1] = s.trick[0]);
            RejectState("duplicate trick player", partialTrick, s => s.trickplayer[1] = s.trickplayer[0]);
            RejectState("wrong trick winner", partialTrick, s => s.trickwinner = BalootEngine.NextSeat(s.trickwinner));
            RejectState("played flag outside domain", partialTrick, s => s.played[s.trick[0]] = 2);

            BalootEngine malformed = BalootEngine.FromSaveString(playing);
            malformed.S.hand = null;
            Check("null state array returns false", !malformed.Validate(), "");
            EndPass("broken RNG, contract, deck, turn and trick states fail safely before resume");
        }

        private static void RejectState(string name, string validSave, Action<BalootEngine.State> mutate)
        {
            BalootEngine e = BalootEngine.FromSaveString(validSave);
            if (e == null) throw new Exception("invalid test baseline: " + name);
            mutate(e.S);
            Check(name + " invalid", !e.Validate(), "");
            // Recalculate the checksum to exercise semantic validation, not
            // just the checksum rejection already covered by corruption tests.
            Check(name + " rejected on restore", BalootEngine.FromSaveString(e.SaveToString()) == null, "");
        }

        private static void TestReportStatus()
        {
            int index = Results.Count;
            Begin("temporary failed suite");
            Results[index].Passed = false;
            Results[index].Detail = "original failure detail";
            EndPass("success summary");
            bool retained = !Results[index].Passed && Results[index].Detail == "original failure detail";
            Results.RemoveAt(index);
            Begin("Test report preserves failure state");
            Check("EndPass cannot overwrite a failure", retained, "");
            EndPass("suite flags agree with failed assertions");
        }

        private static void TestArabic()
        {
            Begin("Arabic shaping and bidi");
            string lamAlef = ArabicText.ForDisplay("لا");
            Check("lam-alef ligature", lamAlef == "\uFEFB", Escape(lamAlef));
            string bLamAlef = ArabicText.ForDisplay("بلا");
            Check("joined lam-alef", bLamAlef == "\uFEFC\uFE91", Escape(bLamAlef));
            string word = ArabicText.ForDisplay("كملنا");
            bool shaped = true;
            for (int i = 0; i < word.Length; i++)
            {
                if (word[i] >= '\u0600' && word[i] <= '\u06FF') { shaped = false; break; }
            }
            Check("words use presentation forms", shaped, Escape(word));
            string mixed = ArabicText.ForDisplay("الهدف 152 نقطة");
            Check("digits preserved", mixed.Contains("152"), Escape(mixed));
            string wrapped = ArabicText.ForDisplayWrapped("كملنا بلوت عربي", 6);
            Check("wrapping", wrapped.Contains("\n"), Escape(wrapped));
            EndPass("shaping produces visual-order presentation forms");
        }

        private static void TestAssets()
        {
            Begin("Recovered asset presence");
            string[] suits = { "s", "h", "c", "d" };
            string[] ranks = { "7", "8", "9", "10", "j", "q", "k", "a" };
            int found = 0;
            for (int s = 0; s < suits.Length; s++)
                for (int r = 0; r < ranks.Length; r++)
                    if (Resources.Load<Texture2D>("Art/cards/" + suits[s] + ranks[r]) != null) found++;
            Check("32 card faces", found == 32, "" + found);
            Check("card back", Resources.Load<Texture2D>("Art/cards/back") != null, "");
            Check("table art", Resources.Load<Texture2D>("Art/game-bg") != null, "");
            Check("menu art", Resources.Load<Texture2D>("Art/menu-bg") != null, "");
            Check("logos", Resources.Load<Texture2D>("Art/Baloot_Logo") != null &&
                           Resources.Load<Texture2D>("Art/kammelna_logo") != null, "");
            Check("avatars", Resources.Load<Texture2D>("Art/avatar1") != null &&
                             Resources.Load<Texture2D>("Art/avatar2") != null &&
                             Resources.Load<Texture2D>("Art/avatar3") != null, "");
            Check("fonts", Resources.Load<Font>("Fonts/HacenLiner") != null &&
                           Resources.Load<Font>("Fonts/Sukar") != null, "");
            Check("music", Resources.Load<AudioClip>("Audio/main-theme") != null, "");
            Check("card audio", Resources.Load<AudioClip>("Audio/card1") != null, "");
            Check("win audio", Resources.Load<AudioClip>("Audio/win-round") != null, "");
            EndPass("all expected recovered resources are present");
        }

        private static void TestFullGames()
        {
            Begin("Full deterministic games");
            int[] seeds = { 1, 7, 2026, 90210 };
            foreach (int seed in seeds)
            {
                BalootEngine e = new BalootEngine(seed, 0);
                int steps = 0;
                while (!e.IsOver && steps < 300000)
                {
                    if (e.Phase == BalootEngine.PhaseBidding && e.Turn == e.HumanSeat)
                    {
                        if (!e.Bid(BalootEngine.BidSun, -1))
                            throw new Exception("seed " + seed + ": human Sun bid rejected");
                    }
                    else if (e.Phase == BalootEngine.PhasePlaying && e.Turn == e.HumanSeat)
                    {
                        int card = e.BotCard();
                        if (card < 0 || !e.PlayCard(card))
                            throw new Exception("seed " + seed + ": human card rejected");
                    }
                    else
                    {
                        if (!e.Advance())
                            throw new Exception("seed " + seed + ": engine stalled in phase " + e.Phase);
                    }
                    steps++;
                    if (!e.Validate())
                        throw new Exception("seed " + seed + ": invalid state at step " + steps);
                }

                Check("seed " + seed + " finished", e.IsOver, "steps=" + steps);
                Check("seed " + seed + " validates", e.Validate(), e.DebugSummary());
                Check("seed " + seed + " target", e.Score(0) >= 152 || e.Score(1) >= 152,
                    e.Score(0) + ":" + e.Score(1));
                Check("seed " + seed + " winner", e.WinnerTeam == 0 || e.WinnerTeam == 1,
                    "" + e.WinnerTeam);
                Check("seed " + seed + " completed game restores", BalootEngine.FromSaveString(e.SaveToString()) != null, "");
            }
            EndPass("four complete games reached 152 with validation");
        }

        // ------------------------------------------------------------------
        private static int Card(int suit, int rank) => rank + 13 * suit;

        private static void SetHand(BalootEngine.State s, int player, int[] cards)
        {
            for (int i = 0; i < 8; i++) s.hand[player * 8 + i] = -1;
            for (int i = 0; i < cards.Length; i++) s.hand[player * 8 + i] = cards[i];
            s.count[player] = cards.Length;
        }

        private static void ResetProjects(BalootEngine.State s)
        {
            s.projectraw[0] = s.projectraw[1] = 0;
            s.projectscore[0] = s.projectscore[1] = 0;
            for (int p = 0; p < 4; p++) { s.playerproject[p] = 0; s.projectbest[p] = 0; }
        }

        private static void Begin(string suite)
        {
            Results.Add(new TestResult { Name = suite, Passed = true, Detail = "" });
        }

        private static void EndPass(string detail)
        {
            if (Results.Count > 0 && Results[Results.Count - 1].Passed)
            {
                Results[Results.Count - 1].Detail = detail;
            }
        }

        private static void Check(string name, bool condition, string detail)
        {
            _checks++;
            if (!condition)
            {
                _failures++;
                if (Results.Count > 0)
                {
                    Results[Results.Count - 1].Passed = false;
                    Results[Results.Count - 1].Detail +=
                        (Results[Results.Count - 1].Detail.Length > 0 ? "; " : "") + name + " [" + detail + "]";
                }
                Debug.LogError("CHECK FAILED: " + name + " " + detail);
            }
            else
            {
                Debug.Log("ok: " + name + (string.IsNullOrEmpty(detail) ? "" : " (" + detail + ")"));
            }
        }

        private static void Fail(string name, Exception e)
        {
            _failures++;
            Results.Add(new TestResult
            {
                Name = name,
                Passed = false,
                Detail = e.GetType().Name + ": " + e.Message
            });
            Debug.LogError("SUITE FAILED: " + name + " " + e);
        }

        private static string Escape(string s)
        {
            if (s == null) return "";
            StringBuilder b = new StringBuilder();
            foreach (char c in s)
            {
                if (c < 32 || c > 126) b.Append("\\u").Append(((int)c).ToString("X4"));
                else b.Append(c);
            }
            return b.ToString();
        }

        private static string JsonEscape(string s)
        {
            if (s == null) return "";
            StringBuilder b = new StringBuilder();
            foreach (char c in s)
            {
                switch (c)
                {
                    case '"': b.Append("\\\""); break;
                    case '\\': b.Append("\\\\"); break;
                    case '\n': b.Append("\\n"); break;
                    case '\r': b.Append("\\r"); break;
                    case '\t': b.Append("\\t"); break;
                    default:
                        if (c < 32) b.Append("\\u").Append(((int)c).ToString("X4"));
                        else b.Append(c);
                        break;
                }
            }
            return b.ToString();
        }

        private static string BuildJson()
        {
            StringBuilder b = new StringBuilder();
            b.Append("{\n");
            b.Append("  \"project\": \"Kammelna Baloot WebGL reconstruction\",\n");
            b.Append("  \"package\": \"com.remalit.kammelna\",\n");
            b.Append("  \"version\": \"3.10.1\",\n");
            b.Append("  \"unity\": \"").Append(JsonEscape(Application.unityVersion)).Append("\",\n");
            b.Append("  \"generatedUtc\": \"").Append(DateTime.UtcNow.ToString("o")).Append("\",\n");
            b.Append("  \"checks\": ").Append(_checks).Append(",\n");
            b.Append("  \"failures\": ").Append(_failures).Append(",\n");
            b.Append("  \"ok\": ").Append(_failures == 0 ? "true" : "false").Append(",\n");
            b.Append("  \"suites\": [\n");
            for (int i = 0; i < Results.Count; i++)
            {
                TestResult r = Results[i];
                b.Append("    {\"name\":\"").Append(JsonEscape(r.Name))
                    .Append("\",\"passed\":").Append(r.Passed ? "true" : "false")
                    .Append(",\"detail\":\"").Append(JsonEscape(r.Detail)).Append("\"}");
                if (i + 1 < Results.Count) b.Append(",");
                b.Append("\n");
            }
            b.Append("  ]\n}\n");
            return b.ToString();
        }

        private static string BuildText()
        {
            StringBuilder b = new StringBuilder();
            b.Append("Kammelna Baloot WebGL reconstruction â€” deterministic tests\n");
            b.Append("Unity ").Append(Application.unityVersion)
                .Append(" Â· ").Append(DateTime.UtcNow.ToString("o")).Append("\n\n");
            foreach (TestResult r in Results)
                b.Append(r.Passed ? "PASS  " : "FAIL  ").Append(r.Name)
                    .Append(" â€” ").Append(r.Detail).Append("\n");
            b.Append("\nchecks=").Append(_checks).Append(" failures=").Append(_failures).Append("\n");
            return b.ToString();
        }
    }
}
