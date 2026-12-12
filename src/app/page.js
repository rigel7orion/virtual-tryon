
"use client";

import { useEffect, useRef, useState } from "react";

const API_URL =
  process.env.NEXT_PUBLIC_API_URL || "http://127.0.0.1:8000";

const GARMENT_ID = "6b1d6e24b918aa88e977728b";
const GARMENT_NAME = "Color-block zip-neck polo sweater";

const ASPECT_MODES = [
  { label: "Auto", value: "auto" },
  { label: "9:16", value: "9 / 16" },
  { label: "3:4", value: "3 / 4" },
  { label: "1:1", value: "1 / 1" },
  { label: "4:3", value: "4 / 3" },
  { label: "16:9", value: "16 / 9" },
];

export default function Home() {
  const personInput = useRef(null);
  const garmentInput = useRef(null);

  const videoRef = useRef(null);
  const stageRef = useRef(null);
  const cameraRef = useRef(null);
  const liveSessionRef = useRef(null);

  const [person, setPerson] = useState(null);
  const [garment, setGarment] = useState(null);

  const [personPreview, setPersonPreview] = useState("");
  const [garmentPreview, setGarmentPreview] = useState("");

  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState("");
  const [details, setDetails] = useState(null);

  const [aspectMode, setAspectMode] = useState("9 / 16");
  const [sourceAspect, setSourceAspect] = useState("9 / 16");

  const [cameraReady, setCameraReady] = useState(false);
  const [starting, setStarting] = useState(false);
  const [isLive, setIsLive] = useState(false);
  const [secondsLeft, setSecondsLeft] = useState(null);

  const [liveMessage, setLiveMessage] = useState(
    "Your live fitting room is ready."
  );

  const isAuto = aspectMode === "auto";
  const activeAspect = isAuto ? sourceAspect : aspectMode;

  const stageMaxWidth =
    activeAspect === "9 / 16"
      ? "420px"
      : activeAspect === "3 / 4"
      ? "560px"
      : activeAspect === "1 / 1"
      ? "640px"
      : "100%";

  // Camera and session cleanup.
  useEffect(() => {
    return () => {
      if (liveSessionRef.current) {
        liveSessionRef.current.end().catch(() => {});
      }

      if (cameraRef.current) {
        cameraRef.current.getTracks().forEach((track) => track.stop());
      }
    };
  }, []);

  // --------------------------------
  // VIDEO ASPECT RATIO
  // --------------------------------

  function updateVideoAspect() {
    const video = videoRef.current;

    if (!video || !video.videoWidth || !video.videoHeight) {
      return;
    }

    setSourceAspect(
      `${video.videoWidth} / ${video.videoHeight}`
    );
  }

  // --------------------------------
  // IMAGE UPLOAD
  // --------------------------------

  function handleFile(file, setFile, setPreview) {
    if (!file) return;

    if (!file.type.startsWith("image/")) {
      setMessage("Please select an image file.");
      return;
    }

    if (file.size > 10 * 1024 * 1024) {
      setMessage("Image must be smaller than 10 MB.");
      return;
    }

    setFile(file);
    setMessage("");
    setDetails(null);

    const reader = new FileReader();

    reader.onload = () => setPreview(reader.result);

    reader.onerror = () => {
      setMessage("Could not read this image.");
    };

    reader.readAsDataURL(file);
  }

  async function handleSubmit(event) {
    event.preventDefault();

    if (!person || !garment) {
      setMessage("Please select both images first.");
      return;
    }

    setLoading(true);
    setMessage("Uploading and validating images...");
    setDetails(null);

    try {
      const formData = new FormData();

      formData.append("person_image", person);
      formData.append("garment_image", garment);

      const response = await fetch(
        `${API_URL}/api/tryon/preview`,
        {
          method: "POST",
          body: formData,
        }
      );

      const data = await response.json();

      if (!response.ok) {
        throw new Error(
          typeof data.detail === "string"
            ? data.detail
            : JSON.stringify(data.detail || "Validation failed.")
        );
      }

      setDetails(data);
      setMessage("Both images passed validation!");

    } catch (error) {
      setMessage(error.message || "Something went wrong.");

    } finally {
      setLoading(false);
    }
  }

  function resetFile(inputRef, setFile, setPreview) {
    setFile(null);
    setPreview("");
    setMessage("");
    setDetails(null);

    if (inputRef.current) {
      inputRef.current.value = "";
    }
  }

  // --------------------------------
  // CAMERA
  // --------------------------------

  function stopLocalCamera() {
    if (cameraRef.current) {
      cameraRef.current.getTracks().forEach((track) => track.stop());
      cameraRef.current = null;
    }

    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }

    setCameraReady(false);
  }

  function getLiveErrorMessage(error) {
    const messages = {
      camera_denied: "Camera permission denied. Allow camera access.",
      camera_unavailable: "No usable camera was found.",
      garment_required: "The prepared garment could not be found.",
      busy: "The live service is busy. Try again later.",
      connect_failed: "Could not connect to the AI video stream.",
      heartbeat_failed: "The live connection was interrupted.",
    };

    return messages[error?.code] ||
      error?.message ||
      "Something went wrong.";
  }

  // --------------------------------
  // CAMERA PREVIEW
  // --------------------------------

  async function enableCameraPreview() {
    if (cameraReady || starting || isLive) return;

    try {
      setLiveMessage("Requesting camera permission...");

      const { openCamera } = await import("tryiton-live");

      const camera = await openCamera();

      cameraRef.current = camera;

      if (videoRef.current) {
        videoRef.current.srcObject = camera;
        await videoRef.current.play();
      }

      setCameraReady(true);
      setLiveMessage("Camera preview active. No paid session started.");

    } catch (error) {
      console.error("Camera error:", error);
      stopLocalCamera();
      setLiveMessage(getLiveErrorMessage(error));
    }
  }

  function stopCameraPreview() {
    if (starting || isLive) return;

    stopLocalCamera();

    setLiveMessage("Camera preview stopped.");
  }

  // --------------------------------
  // START LIVE AI TRY-ON
  // --------------------------------

  async function startLiveTryOn() {
    if (starting || isLive) return;

    setStarting(true);
    setSecondsLeft(null);
    setLiveMessage("Preparing your fitting room...");

    try {
      const {
        openCamera,
        connectLiveTryOn,
        attachStream,
      } = await import("tryiton-live");

      // Open camera before starting the paid session.
      let camera = cameraRef.current;

      const cameraActive =
        camera &&
        camera.getTracks().some(
          (track) => track.readyState === "live"
        );

      if (!cameraActive) {
        setLiveMessage("Opening camera...");

        camera = await openCamera();
        cameraRef.current = camera;
      }

      if (videoRef.current) {
        videoRef.current.srcObject = camera;
        await videoRef.current.play();
      }

      setCameraReady(true);

      // Request the paid session from our backend.
      setLiveMessage("Camera ready. Starting AI session...");

      const response = await fetch(
        `${API_URL}/api/live/start-session`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            garment_id: GARMENT_ID,
          }),
        }
      );

      const startData = await response.json().catch(() => ({}));

      if (!response.ok) {
        const detail =
          startData.detail ||
          startData.message ||
          "Could not start the live session.";

        throw new Error(
          typeof detail === "string"
            ? detail
            : JSON.stringify(detail)
        );
      }

      setLiveMessage("Connecting to AI video...");

      // Send the complete session response to the SDK.
      const live = await connectLiveTryOn(startData, {
        camera,

        onStream: (stream) => {
          if (videoRef.current) {
            attachStream(videoRef.current, stream);
          }

          setIsLive(true);
          setLiveMessage("AI virtual try-on is LIVE!");
        },

        disclosure: {
          container: stageRef.current,
          label: "AI-modified video",
          position: "bottom-right",
        },

        onSecondsLeft: (seconds) => {
          setSecondsLeft(seconds);
        },

        onFailover: () => {
          setLiveMessage("Switching to backup AI stream...");
        },

        onEnd: ({ reason, session }) => {
          liveSessionRef.current = null;

          const charged = session?.creditsCharged;

          setIsLive(false);
          setStarting(false);
          setSecondsLeft(null);

          stopLocalCamera();

          setLiveMessage(
            `Session ended: ${reason || "finished"}.` +
            (charged != null
              ? ` Credits charged: ${charged}.`
              : "")
          );
        },
      });

      liveSessionRef.current = live;

      setIsLive(true);
      setStarting(false);
      setLiveMessage("AI virtual try-on is LIVE!");

    } catch (error) {
      console.error("Live try-on error:", error);

      liveSessionRef.current = null;

      stopLocalCamera();

      setIsLive(false);
      setStarting(false);
      setSecondsLeft(null);

      setLiveMessage(getLiveErrorMessage(error));
    }
  }

  // --------------------------------
  // STOP LIVE TRY-ON
  // --------------------------------

  async function stopLiveTryOn() {
    const live = liveSessionRef.current;

    setLiveMessage("Ending AI session...");

    try {
      if (live) {
        await live.end();
      }

    } catch (error) {
      console.error("Session stop error:", error);

    } finally {
      liveSessionRef.current = null;

      stopLocalCamera();

      setIsLive(false);
      setStarting(false);
      setSecondsLeft(null);

      setLiveMessage("Live try-on stopped.");
    }
  }

  // --------------------------------
  // USER INTERFACE
  // --------------------------------

  return (
    <main className="min-h-screen bg-neutral-950 text-white p-6 md:p-12">

      <div className="max-w-5xl mx-auto">

        <p className="text-sm tracking-widest text-purple-400">
          VIRTUAL TRY-ON LAB
        </p>

        <h1 className="text-4xl md:text-6xl font-bold mt-4">
          Wear it before
          <br />
          you buy it.
        </h1>

        <p className="text-neutral-400 mt-4">
          Experience real-time AI-powered virtual clothing try-on.
        </p>

        {/* LIVE FITTING ROOM */}

        <section className="mt-12 border border-purple-500/40 rounded-3xl p-5 md:p-7 bg-neutral-900/60">

          <div className="flex flex-wrap justify-between items-start gap-4 mb-6">

            <div>
              <p className="text-sm tracking-widest text-purple-400">
                LIVE FITTING ROOM
              </p>

              <h2 className="text-2xl md:text-3xl font-bold mt-2">
                Try it on, live.
              </h2>

              <p className="text-sm text-neutral-400 mt-2">
                Choose your camera display format.
              </p>
            </div>

            <span
              className={`text-xs px-3 py-2 rounded-full border ${
                isLive
                  ? "border-green-500 text-green-400"
                  : cameraReady
                  ? "border-blue-500 text-blue-400"
                  : "border-neutral-700 text-neutral-400"
              }`}
            >
              {isLive
                ? "● LIVE"
                : cameraReady
                ? "● CAMERA READY"
                : "○ OFFLINE"}
            </span>

          </div>

          {/* ASPECT RATIO SELECTOR */}

          <div className="mb-5">

            <p className="text-xs uppercase tracking-widest text-neutral-500 mb-3">
              Video format
            </p>

            <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">

              {ASPECT_MODES.map((mode) => (
                <button
                  key={mode.value}
                  type="button"
                  onClick={() => setAspectMode(mode.value)}
                  className={`rounded-xl p-3 text-sm font-semibold border transition ${
                    aspectMode === mode.value
                      ? "bg-purple-600 border-purple-400 text-white"
                      : "bg-neutral-950 border-neutral-700 text-neutral-400 hover:border-purple-400"
                  }`}
                >
                  {mode.label}
                </button>
              ))}

            </div>

            <p className="text-xs text-neutral-500 mt-3">
              {isAuto
                ? "Auto follows the camera or AI stream's actual dimensions."
                : `Display frame set to ${aspectMode.replace(" / ", ":")}.`}
            </p>

          </div>

          {/* VIDEO STAGE */}

          <div
            ref={stageRef}
            className="relative overflow-hidden rounded-2xl bg-black border border-neutral-800 mx-auto transition-all duration-300"
            style={{
              width: "100%",
              maxWidth: stageMaxWidth,
              aspectRatio: activeAspect,
            }}
          >

            <video
              ref={videoRef}
              autoPlay
              playsInline
              muted
              onLoadedMetadata={updateVideoAspect}
              className="absolute inset-0 w-full h-full"
              style={{
                objectFit: "contain",
                backgroundColor: "#000000",
              }}
            />

            {!cameraReady && !isLive && (
              <div className="absolute inset-0 flex flex-col items-center justify-center text-center p-6 pointer-events-none">

                <div className="text-5xl mb-4">📷</div>

                <p className="text-lg font-semibold">
                  Your fitting room is waiting
                </p>

                <p className="text-sm text-neutral-500 mt-2">
                  Enable your camera to see the preview.
                </p>

              </div>
            )}

          </div>

          {/* GARMENT DETAILS */}

          <div className="mt-5 rounded-xl border border-neutral-800 bg-neutral-950 p-4">

            <p className="text-xs uppercase tracking-widest text-neutral-500">
              Selected garment
            </p>

            <h3 className="font-semibold mt-2">
              {GARMENT_NAME}
            </h3>

            <p className="text-xs text-neutral-500 mt-2 break-all">
              Garment ID: {GARMENT_ID}
            </p>

            <p className="text-xs text-green-400 mt-2">
              ✓ Garment successfully prepared
            </p>

          </div>

          {/* CONTROLS */}

          <div className="grid sm:grid-cols-3 gap-3 mt-5">

            <button
              type="button"
              onClick={
                cameraReady
                  ? stopCameraPreview
                  : enableCameraPreview
              }
              disabled={starting || isLive}
              className="rounded-xl border border-neutral-600 p-4 font-semibold hover:bg-neutral-800 disabled:opacity-40 transition"
            >
              {cameraReady
                ? "Stop camera preview"
                : "Preview camera"}
            </button>

            <button
              type="button"
              onClick={startLiveTryOn}
              disabled={starting || isLive}
              className="rounded-xl bg-purple-600 hover:bg-purple-500 disabled:opacity-40 p-4 font-semibold transition"
            >
              {starting
                ? "Connecting..."
                : "Start AI try-on"}
            </button>

            <button
              type="button"
              onClick={stopLiveTryOn}
              disabled={!isLive}
              className="rounded-xl border border-red-500/60 text-red-400 hover:bg-red-500/10 disabled:opacity-30 p-4 font-semibold transition"
            >
              Stop try-on
            </button>

          </div>

          {/* STATUS */}

          <div className="mt-5 rounded-xl bg-neutral-950 border border-neutral-800 p-4">

            <p className="text-sm text-neutral-300">
              {liveMessage}
            </p>

            {isLive && secondsLeft !== null && (
              <p className="text-sm text-green-400 mt-2">
                Time remaining: {secondsLeft} seconds
              </p>
            )}

          </div>

          <p className="mt-4 text-xs leading-6 text-neutral-500">
            Camera preview is free. Starting AI try-on launches the
            billable session. Your current backend caps it at 10 seconds.
          </p>

        </section>

        {/* IMAGE VALIDATION */}

        <section className="mt-16">

          <p className="text-sm tracking-widest text-purple-400">
            IMAGE VALIDATION
          </p>

          <h2 className="text-2xl md:text-3xl font-bold mt-2">
            Test image uploads
          </h2>

          <p className="text-neutral-400 mt-2">
            Validate a person photo and a garment photo.
            This section does not run AI inference.
          </p>

          <form
            onSubmit={handleSubmit}
            className="grid md:grid-cols-2 gap-6 mt-8"
          >

            {/* PERSON IMAGE */}

            <div className="border border-neutral-700 rounded-2xl p-5">

              <h3 className="text-xl font-semibold mb-4">
                Your photo
              </h3>

              <input
                ref={personInput}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                className="sr-only"
                onChange={(e) =>
                  handleFile(
                    e.target.files?.[0],
                    setPerson,
                    setPersonPreview
                  )
                }
              />

              <button
                type="button"
                onClick={() => personInput.current?.click()}
                className="w-full rounded-xl border border-purple-500 p-4 hover:bg-purple-500/20 transition"
              >
                {person
                  ? "Change person photo"
                  : "Choose person photo"}
              </button>

              {personPreview && (
                <div className="mt-5">

                  <img
                    src={personPreview}
                    alt="Person preview"
                    className="rounded-xl max-h-80 mx-auto"
                  />

                  <button
                    type="button"
                    onClick={() =>
                      resetFile(
                        personInput,
                        setPerson,
                        setPersonPreview
                      )
                    }
                    className="mt-3 text-sm text-red-400"
                  >
                    Remove photo
                  </button>

                </div>
              )}

            </div>

            {/* GARMENT IMAGE */}

            <div className="border border-neutral-700 rounded-2xl p-5">

              <h3 className="text-xl font-semibold mb-4">
                Garment photo
              </h3>

              <input
                ref={garmentInput}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                className="sr-only"
                onChange={(e) =>
                  handleFile(
                    e.target.files?.[0],
                    setGarment,
                    setGarmentPreview
                  )
                }
              />

              <button
                type="button"
                onClick={() => garmentInput.current?.click()}
                className="w-full rounded-xl border border-purple-500 p-4 hover:bg-purple-500/20 transition"
              >
                {garment
                  ? "Change garment photo"
                  : "Choose garment photo"}
              </button>

              {garmentPreview && (
                <div className="mt-5">

                  <img
                    src={garmentPreview}
                    alt="Garment preview"
                    className="rounded-xl max-h-80 mx-auto"
                  />

                  <button
                    type="button"
                    onClick={() =>
                      resetFile(
                        garmentInput,
                        setGarment,
                        setGarmentPreview
                      )
                    }
                    className="mt-3 text-sm text-red-400"
                  >
                    Remove photo
                  </button>

                </div>
              )}

            </div>

            <button
              type="submit"
              disabled={loading}
              className="md:col-span-2 bg-neutral-800 hover:bg-neutral-700 disabled:opacity-50 rounded-xl p-4 font-semibold transition"
            >
              {loading ? "Validating..." : "Validate images"}
            </button>

          </form>

          {message && (
            <div className="mt-8 rounded-xl border border-neutral-700 p-5">
              {message}
            </div>
          )}

          {details && (
            <pre className="mt-5 overflow-auto rounded-xl bg-neutral-900 p-5 text-sm text-green-300">
              {JSON.stringify(details, null, 2)}
            </pre>
          )}

        </section>

      </div>

    </main>
  );
}

"use client";

import { useEffect, useRef, useState } from "react";

const API_URL =
  process.env.NEXT_PUBLIC_API_URL || "http://127.0.0.1:8000";

const GARMENT_ID = "6b1d6e24b918aa88e977728b";
const GARMENT_NAME = "Color-block zip-neck polo sweater";

const ASPECT_MODES = [
  { label: "Auto", value: "auto" },
  { label: "9:16", value: "9 / 16" },
  { label: "3:4", value: "3 / 4" },
  { label: "1:1", value: "1 / 1" },
  { label: "4:3", value: "4 / 3" },
  { label: "16:9", value: "16 / 9" },
];

export default function Home() {
  const personInput = useRef(null);
  const garmentInput = useRef(null);

  const videoRef = useRef(null);
  const stageRef = useRef(null);
  const cameraRef = useRef(null);
  const liveSessionRef = useRef(null);

  const [person, setPerson] = useState(null);
  const [garment, setGarment] = useState(null);

  const [personPreview, setPersonPreview] = useState("");
  const [garmentPreview, setGarmentPreview] = useState("");

  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState("");
  const [details, setDetails] = useState(null);

  const [aspectMode, setAspectMode] = useState("9 / 16");
  const [sourceAspect, setSourceAspect] = useState("9 / 16");

  const [cameraReady, setCameraReady] = useState(false);
  const [starting, setStarting] = useState(false);
  const [isLive, setIsLive] = useState(false);
  const [secondsLeft, setSecondsLeft] = useState(null);

  const [liveMessage, setLiveMessage] = useState(
    "Your live fitting room is ready."
  );

  const isAuto = aspectMode === "auto";
  const activeAspect = isAuto ? sourceAspect : aspectMode;

  const stageMaxWidth =
    activeAspect === "9 / 16"
      ? "420px"
      : activeAspect === "3 / 4"
      ? "560px"
      : activeAspect === "1 / 1"
      ? "640px"
      : "100%";

  // Camera and session cleanup.
  useEffect(() => {
    return () => {
      if (liveSessionRef.current) {
        liveSessionRef.current.end().catch(() => {});
      }

      if (cameraRef.current) {
        cameraRef.current.getTracks().forEach((track) => track.stop());
      }
    };
  }, []);

  // --------------------------------
  // VIDEO ASPECT RATIO
  // --------------------------------

  function updateVideoAspect() {
    const video = videoRef.current;

    if (!video || !video.videoWidth || !video.videoHeight) {
      return;
    }

    setSourceAspect(
      `${video.videoWidth} / ${video.videoHeight}`
    );
  }

  // --------------------------------
  // IMAGE UPLOAD
  // --------------------------------

  function handleFile(file, setFile, setPreview) {
    if (!file) return;

    if (!file.type.startsWith("image/")) {
      setMessage("Please select an image file.");
      return;
    }

    if (file.size > 10 * 1024 * 1024) {
      setMessage("Image must be smaller than 10 MB.");
      return;
    }

    setFile(file);
    setMessage("");
    setDetails(null);

    const reader = new FileReader();

    reader.onload = () => setPreview(reader.result);

    reader.onerror = () => {
      setMessage("Could not read this image.");
    };

    reader.readAsDataURL(file);
  }

  async function handleSubmit(event) {
    event.preventDefault();

    if (!person || !garment) {
      setMessage("Please select both images first.");
      return;
    }

    setLoading(true);
    setMessage("Uploading and validating images...");
    setDetails(null);

    try {
      const formData = new FormData();

      formData.append("person_image", person);
      formData.append("garment_image", garment);

      const response = await fetch(
        `${API_URL}/api/tryon/preview`,
        {
          method: "POST",
          body: formData,
        }
      );

      const data = await response.json();

      if (!response.ok) {
        throw new Error(
          typeof data.detail === "string"
            ? data.detail
            : JSON.stringify(data.detail || "Validation failed.")
        );
      }

      setDetails(data);
      setMessage("Both images passed validation!");

    } catch (error) {
      setMessage(error.message || "Something went wrong.");

    } finally {
      setLoading(false);
    }
  }

  function resetFile(inputRef, setFile, setPreview) {
    setFile(null);
    setPreview("");
    setMessage("");
    setDetails(null);

    if (inputRef.current) {
      inputRef.current.value = "";
    }
  }

  // --------------------------------
  // CAMERA
  // --------------------------------

  function stopLocalCamera() {
    if (cameraRef.current) {
      cameraRef.current.getTracks().forEach((track) => track.stop());
      cameraRef.current = null;
    }

    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }

    setCameraReady(false);
  }

  function getLiveErrorMessage(error) {
    const messages = {
      camera_denied: "Camera permission denied. Allow camera access.",
      camera_unavailable: "No usable camera was found.",
      garment_required: "The prepared garment could not be found.",
      busy: "The live service is busy. Try again later.",
      connect_failed: "Could not connect to the AI video stream.",
      heartbeat_failed: "The live connection was interrupted.",
    };

    return messages[error?.code] ||
      error?.message ||
      "Something went wrong.";
  }

  // --------------------------------
  // CAMERA PREVIEW
  // --------------------------------

  async function enableCameraPreview() {
    if (cameraReady || starting || isLive) return;

    try {
      setLiveMessage("Requesting camera permission...");

      const { openCamera } = await import("tryiton-live");

      const camera = await openCamera();

      cameraRef.current = camera;

      if (videoRef.current) {
        videoRef.current.srcObject = camera;
        await videoRef.current.play();
      }

      setCameraReady(true);
      setLiveMessage("Camera preview active. No paid session started.");

    } catch (error) {
      console.error("Camera error:", error);
      stopLocalCamera();
      setLiveMessage(getLiveErrorMessage(error));
    }
  }

  function stopCameraPreview() {
    if (starting || isLive) return;

    stopLocalCamera();

    setLiveMessage("Camera preview stopped.");
  }

  // --------------------------------
  // START LIVE AI TRY-ON
  // --------------------------------

  async function startLiveTryOn() {
    if (starting || isLive) return;

    setStarting(true);
    setSecondsLeft(null);
    setLiveMessage("Preparing your fitting room...");

    try {
      const {
        openCamera,
        connectLiveTryOn,
        attachStream,
      } = await import("tryiton-live");

      // Open camera before starting the paid session.
      let camera = cameraRef.current;

      const cameraActive =
        camera &&
        camera.getTracks().some(
          (track) => track.readyState === "live"
        );

      if (!cameraActive) {
        setLiveMessage("Opening camera...");

        camera = await openCamera();
        cameraRef.current = camera;
      }

      if (videoRef.current) {
        videoRef.current.srcObject = camera;
        await videoRef.current.play();
      }

      setCameraReady(true);

      // Request the paid session from our backend.
      setLiveMessage("Camera ready. Starting AI session...");

      const response = await fetch(
        `${API_URL}/api/live/start-session`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            garment_id: GARMENT_ID,
          }),
        }
      );

      const startData = await response.json().catch(() => ({}));

      if (!response.ok) {
        const detail =
          startData.detail ||
          startData.message ||
          "Could not start the live session.";

        throw new Error(
          typeof detail === "string"
            ? detail
            : JSON.stringify(detail)
        );
      }

      setLiveMessage("Connecting to AI video...");

      // Send the complete session response to the SDK.
      const live = await connectLiveTryOn(startData, {
        camera,

        onStream: (stream) => {
          if (videoRef.current) {
            attachStream(videoRef.current, stream);
          }

          setIsLive(true);
          setLiveMessage("AI virtual try-on is LIVE!");
        },

        disclosure: {
          container: stageRef.current,
          label: "AI-modified video",
          position: "bottom-right",
        },

        onSecondsLeft: (seconds) => {
          setSecondsLeft(seconds);
        },

        onFailover: () => {
          setLiveMessage("Switching to backup AI stream...");
        },

        onEnd: ({ reason, session }) => {
          liveSessionRef.current = null;

          const charged = session?.creditsCharged;

          setIsLive(false);
          setStarting(false);
          setSecondsLeft(null);

          stopLocalCamera();

          setLiveMessage(
            `Session ended: ${reason || "finished"}.` +
            (charged != null
              ? ` Credits charged: ${charged}.`
              : "")
          );
        },
      });

      liveSessionRef.current = live;

      setIsLive(true);
      setStarting(false);
      setLiveMessage("AI virtual try-on is LIVE!");

    } catch (error) {
      console.error("Live try-on error:", error);

      liveSessionRef.current = null;

      stopLocalCamera();

      setIsLive(false);
      setStarting(false);
      setSecondsLeft(null);

      setLiveMessage(getLiveErrorMessage(error));
    }
  }

  // --------------------------------
  // STOP LIVE TRY-ON
  // --------------------------------

  async function stopLiveTryOn() {
    const live = liveSessionRef.current;

    setLiveMessage("Ending AI session...");

    try {
      if (live) {
        await live.end();
      }

    } catch (error) {
      console.error("Session stop error:", error);

    } finally {
      liveSessionRef.current = null;

      stopLocalCamera();

      setIsLive(false);
      setStarting(false);
      setSecondsLeft(null);

      setLiveMessage("Live try-on stopped.");
    }
  }

  // --------------------------------
  // USER INTERFACE
  // --------------------------------

  return (
    <main className="min-h-screen bg-neutral-950 text-white p-6 md:p-12">

      <div className="max-w-5xl mx-auto">

        <p className="text-sm tracking-widest text-purple-400">
          VIRTUAL TRY-ON LAB
        </p>

        <h1 className="text-4xl md:text-6xl font-bold mt-4">
          Wear it before
          <br />
          you buy it.
        </h1>

        <p className="text-neutral-400 mt-4">
          Experience real-time AI-powered virtual clothing try-on.
        </p>

        {/* LIVE FITTING ROOM */}

        <section className="mt-12 border border-purple-500/40 rounded-3xl p-5 md:p-7 bg-neutral-900/60">

          <div className="flex flex-wrap justify-between items-start gap-4 mb-6">

            <div>
              <p className="text-sm tracking-widest text-purple-400">
                LIVE FITTING ROOM
              </p>

              <h2 className="text-2xl md:text-3xl font-bold mt-2">
                Try it on, live.
              </h2>

              <p className="text-sm text-neutral-400 mt-2">
                Choose your camera display format.
              </p>
            </div>

            <span
              className={`text-xs px-3 py-2 rounded-full border ${
                isLive
                  ? "border-green-500 text-green-400"
                  : cameraReady
                  ? "border-blue-500 text-blue-400"
                  : "border-neutral-700 text-neutral-400"
              }`}
            >
              {isLive
                ? "● LIVE"
                : cameraReady
                ? "● CAMERA READY"
                : "○ OFFLINE"}
            </span>

          </div>

          {/* ASPECT RATIO SELECTOR */}

          <div className="mb-5">

            <p className="text-xs uppercase tracking-widest text-neutral-500 mb-3">
              Video format
            </p>

            <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">

              {ASPECT_MODES.map((mode) => (
                <button
                  key={mode.value}
                  type="button"
                  onClick={() => setAspectMode(mode.value)}
                  className={`rounded-xl p-3 text-sm font-semibold border transition ${
                    aspectMode === mode.value
                      ? "bg-purple-600 border-purple-400 text-white"
                      : "bg-neutral-950 border-neutral-700 text-neutral-400 hover:border-purple-400"
                  }`}
                >
                  {mode.label}
                </button>
              ))}

            </div>

            <p className="text-xs text-neutral-500 mt-3">
              {isAuto
                ? "Auto follows the camera or AI stream's actual dimensions."
                : `Display frame set to ${aspectMode.replace(" / ", ":")}.`}
            </p>

          </div>

          {/* VIDEO STAGE */}

          <div
            ref={stageRef}
            className="relative overflow-hidden rounded-2xl bg-black border border-neutral-800 mx-auto transition-all duration-300"
            style={{
              width: "100%",
              maxWidth: stageMaxWidth,
              aspectRatio: activeAspect,
            }}
          >

            <video
              ref={videoRef}
              autoPlay
              playsInline
              muted
              onLoadedMetadata={updateVideoAspect}
              className="absolute inset-0 w-full h-full"
              style={{
                objectFit: "contain",
                backgroundColor: "#000000",
              }}
            />

            {!cameraReady && !isLive && (
              <div className="absolute inset-0 flex flex-col items-center justify-center text-center p-6 pointer-events-none">

                <div className="text-5xl mb-4">📷</div>

                <p className="text-lg font-semibold">
                  Your fitting room is waiting
                </p>

                <p className="text-sm text-neutral-500 mt-2">
                  Enable your camera to see the preview.
                </p>

              </div>
            )}

          </div>

          {/* GARMENT DETAILS */}

          <div className="mt-5 rounded-xl border border-neutral-800 bg-neutral-950 p-4">

            <p className="text-xs uppercase tracking-widest text-neutral-500">
              Selected garment
            </p>

            <h3 className="font-semibold mt-2">
              {GARMENT_NAME}
            </h3>

            <p className="text-xs text-neutral-500 mt-2 break-all">
              Garment ID: {GARMENT_ID}
            </p>

            <p className="text-xs text-green-400 mt-2">
              ✓ Garment successfully prepared
            </p>

          </div>

          {/* CONTROLS */}

          <div className="grid sm:grid-cols-3 gap-3 mt-5">

            <button
              type="button"
              onClick={
                cameraReady
                  ? stopCameraPreview
                  : enableCameraPreview
              }
              disabled={starting || isLive}
              className="rounded-xl border border-neutral-600 p-4 font-semibold hover:bg-neutral-800 disabled:opacity-40 transition"
            >
              {cameraReady
                ? "Stop camera preview"
                : "Preview camera"}
            </button>

            <button
              type="button"
              onClick={startLiveTryOn}
              disabled={starting || isLive}
              className="rounded-xl bg-purple-600 hover:bg-purple-500 disabled:opacity-40 p-4 font-semibold transition"
            >
              {starting
                ? "Connecting..."
                : "Start AI try-on"}
            </button>

            <button
              type="button"
              onClick={stopLiveTryOn}
              disabled={!isLive}
              className="rounded-xl border border-red-500/60 text-red-400 hover:bg-red-500/10 disabled:opacity-30 p-4 font-semibold transition"
            >
              Stop try-on
            </button>

          </div>

          {/* STATUS */}

          <div className="mt-5 rounded-xl bg-neutral-950 border border-neutral-800 p-4">

            <p className="text-sm text-neutral-300">
              {liveMessage}
            </p>

            {isLive && secondsLeft !== null && (
              <p className="text-sm text-green-400 mt-2">
                Time remaining: {secondsLeft} seconds
              </p>
            )}

          </div>

          <p className="mt-4 text-xs leading-6 text-neutral-500">
            Camera preview is free. Starting AI try-on launches the
            billable session. Your current backend caps it at 10 seconds.
          </p>

        </section>

        {/* IMAGE VALIDATION */}

        <section className="mt-16">

          <p className="text-sm tracking-widest text-purple-400">
            IMAGE VALIDATION
          </p>

          <h2 className="text-2xl md:text-3xl font-bold mt-2">
            Test image uploads
          </h2>

          <p className="text-neutral-400 mt-2">
            Validate a person photo and a garment photo.
            This section does not run AI inference.
          </p>

          <form
            onSubmit={handleSubmit}
            className="grid md:grid-cols-2 gap-6 mt-8"
          >

            {/* PERSON IMAGE */}

            <div className="border border-neutral-700 rounded-2xl p-5">

              <h3 className="text-xl font-semibold mb-4">
                Your photo
              </h3>

              <input
                ref={personInput}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                className="sr-only"
                onChange={(e) =>
                  handleFile(
                    e.target.files?.[0],
                    setPerson,
                    setPersonPreview
                  )
                }
              />

              <button
                type="button"
                onClick={() => personInput.current?.click()}
                className="w-full rounded-xl border border-purple-500 p-4 hover:bg-purple-500/20 transition"
              >
                {person
                  ? "Change person photo"
                  : "Choose person photo"}
              </button>

              {personPreview && (
                <div className="mt-5">

                  <img
                    src={personPreview}
                    alt="Person preview"
                    className="rounded-xl max-h-80 mx-auto"
                  />

                  <button
                    type="button"
                    onClick={() =>
                      resetFile(
                        personInput,
                        setPerson,
                        setPersonPreview
                      )
                    }
                    className="mt-3 text-sm text-red-400"
                  >
                    Remove photo
                  </button>

                </div>
              )}

            </div>

            {/* GARMENT IMAGE */}

            <div className="border border-neutral-700 rounded-2xl p-5">

              <h3 className="text-xl font-semibold mb-4">
                Garment photo
              </h3>

              <input
                ref={garmentInput}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                className="sr-only"
                onChange={(e) =>
                  handleFile(
                    e.target.files?.[0],
                    setGarment,
                    setGarmentPreview
                  )
                }
              />

              <button
                type="button"
                onClick={() => garmentInput.current?.click()}
                className="w-full rounded-xl border border-purple-500 p-4 hover:bg-purple-500/20 transition"
              >
                {garment
                  ? "Change garment photo"
                  : "Choose garment photo"}
              </button>

              {garmentPreview && (
                <div className="mt-5">

                  <img
                    src={garmentPreview}
                    alt="Garment preview"
                    className="rounded-xl max-h-80 mx-auto"
                  />

                  <button
                    type="button"
                    onClick={() =>
                      resetFile(
                        garmentInput,
                        setGarment,
                        setGarmentPreview
                      )
                    }
                    className="mt-3 text-sm text-red-400"
                  >
                    Remove photo
                  </button>

                </div>
              )}

            </div>

            <button
              type="submit"
              disabled={loading}
              className="md:col-span-2 bg-neutral-800 hover:bg-neutral-700 disabled:opacity-50 rounded-xl p-4 font-semibold transition"
            >
              {loading ? "Validating..." : "Validate images"}
            </button>

          </form>

          {message && (
            <div className="mt-8 rounded-xl border border-neutral-700 p-5">
              {message}
            </div>
          )}

          {details && (
            <pre className="mt-5 overflow-auto rounded-xl bg-neutral-900 p-5 text-sm text-green-300">
              {JSON.stringify(details, null, 2)}
            </pre>
          )}

        </section>

      </div>

    </main>
  );
}
