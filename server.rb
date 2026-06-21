require "json"
require "net/http"
require "securerandom"
require "uri"
require "webrick"

ROOT = File.expand_path(__dir__)
PUBLIC_DIR = File.join(ROOT, "public")

def load_env_file(name)
  path = File.join(ROOT, name)
  return unless File.exist?(path)

  File.readlines(path, chomp: true).each do |line|
    stripped = line.strip
    next if stripped.empty? || stripped.start_with?("#") || !stripped.include?("=")

    key, value = stripped.split("=", 2)
    ENV[key.strip] ||= value.strip.gsub(/\A['"]|['"]\z/, "")
  end
end

load_env_file(".env.local")
load_env_file(".env")

PORT = Integer(ENV.fetch("PORT", "3000"))

$demo_memory_store = {}

SEED_MEMORIES = [
  {
    "id" => "tripvault_style_wandering",
    "title" => "Loves wandering trips",
    "text" => "Traveler loved Kyoto because of small alleys, quiet cafes, stationery shops, and unplanned neighborhood wandering. They prefer markets and lived-in streets over packed museum days."
  },
  {
    "id" => "tripvault_pace_slow_mornings",
    "title" => "Pace and schedule",
    "text" => "Traveler dislikes early flights and early mornings. Past trips work best when each day has one or two strong anchors with plenty of open space."
  },
  {
    "id" => "tripvault_partner_food",
    "title" => "Partner food constraints",
    "text" => "Traveler's partner is vegetarian. Restaurant plans should make vegetarian options feel central, not like an afterthought."
  },
  {
    "id" => "tripvault_rome_lesson",
    "title" => "Rome lesson",
    "text" => "The Rome trip had too much transit and too many reservations. The best memory was a midnight walk after rain, so future trips should leave room for atmospheric walks."
  },
  {
    "id" => "tripvault_budget_story",
    "title" => "Budget and souvenirs",
    "text" => "Traveler prefers comfortable midrange hotels, walkable neighborhoods, scenic trains, local workshops, bookstores, and one memorable food or craft splurge instead of luxury lodging."
  }
].freeze

DESTINATION_IMAGES = [
  ["lisbon", "https://images.unsplash.com/photo-1555881400-74d7acaacd8b?auto=format&fit=crop&w=1500&q=80"],
  ["tokyo", "https://images.unsplash.com/photo-1540959733332-eab4deabeeaf?auto=format&fit=crop&w=1500&q=80"],
  ["kyoto", "https://images.unsplash.com/photo-1493976040374-85c8e12f0c0e?auto=format&fit=crop&w=1500&q=80"],
  ["paris", "https://images.unsplash.com/photo-1502602898657-3e91760cbb34?auto=format&fit=crop&w=1500&q=80"],
  ["rome", "https://images.unsplash.com/photo-1552832230-c0197dd311b5?auto=format&fit=crop&w=1500&q=80"],
  ["barcelona", "https://images.unsplash.com/photo-1539037116277-4db20889f2d4?auto=format&fit=crop&w=1500&q=80"],
  ["iceland", "https://images.unsplash.com/photo-1504829857797-ddff29c27927?auto=format&fit=crop&w=1500&q=80"],
  ["mexico city", "https://images.unsplash.com/photo-1518659526054-190340b32735?auto=format&fit=crop&w=1500&q=80"],
  ["seoul", "https://images.unsplash.com/photo-1538485399081-7c8ed96f1b2f?auto=format&fit=crop&w=1500&q=80"]
].freeze

def hydra_configured?
  !hydra_api_key.empty? && !hydra_tenant_id.empty?
end

def hydra_base_url
  ENV.fetch("HYDRA_DB_BASE_URL", "https://api.hydradb.com")
end

def hydra_api_key
  ENV.fetch("HYDRA_DB_API_KEY", "")
end

def hydra_tenant_id
  ENV["HYDRA_DB_TENANT_ID"] || ENV.fetch("HYDRADB_TENANT_ID", "")
end

def openai_api_key
  ENV.fetch("OPENAI_API_KEY", "")
end

def openai_model
  ENV.fetch("OPENAI_MODEL", "gpt-4.1-mini")
end

def config_status
  {
    "hydraConfigured" => hydra_configured?,
    "openaiConfigured" => !openai_api_key.empty?,
    "tenantIdPresent" => !hydra_tenant_id.empty?,
    "hydraBaseUrl" => hydra_base_url,
    "hydraTenantId" => hydra_tenant_id,
    "hydraApiKeyMasked" => mask_secret(hydra_api_key),
    "openaiApiKeyMasked" => mask_secret(openai_api_key),
    "model" => openai_model
  }
end

def save_config(body)
  updates = {}
  updates["HYDRA_DB_API_KEY"] = body["hydraApiKey"].to_s.strip if body.key?("hydraApiKey")
  updates["HYDRA_DB_TENANT_ID"] = body["hydraTenantId"].to_s.strip if body.key?("hydraTenantId")
  updates["HYDRA_DB_BASE_URL"] = body["hydraBaseUrl"].to_s.strip if body.key?("hydraBaseUrl")
  updates["OPENAI_API_KEY"] = body["openaiApiKey"].to_s.strip if body.key?("openaiApiKey")
  updates["OPENAI_MODEL"] = body["openaiModel"].to_s.strip if body.key?("openaiModel")

  updates.each do |key, value|
    next if key == "HYDRA_DB_BASE_URL" && value.empty?
    next if key == "OPENAI_MODEL" && value.empty?

    ENV[key] = value
  end

  write_env_local
  validation = validate_hydra_credentials
  config_status.merge("validation" => validation)
end

def write_env_local
  lines = [
    "HYDRA_DB_API_KEY=#{env_value(hydra_api_key)}",
    "HYDRA_DB_TENANT_ID=#{env_value(hydra_tenant_id)}",
    "OPENAI_API_KEY=#{env_value(openai_api_key)}",
    "HYDRA_DB_BASE_URL=#{env_value(hydra_base_url)}",
    "OPENAI_MODEL=#{env_value(openai_model)}"
  ]
  File.write(File.join(ROOT, ".env.local"), "#{lines.join("\n")}\n")
end

def validate_hydra_credentials
  return { "ok" => false, "detail" => "HydraDB API key and tenant ID are required." } unless hydra_configured?

  post_json(
    "#{hydra_base_url}/query",
    {
      "Authorization" => "Bearer #{hydra_api_key}",
      "API-Version" => "2",
      "Content-Type" => "application/json"
    },
    {
      "tenant_id" => hydra_tenant_id,
      "sub_tenant_id" => "tripvault_config_check",
      "query" => "TripVault configuration check",
      "type" => "memory",
      "query_by" => "hybrid",
      "mode" => "fast",
      "max_results" => 1
    }
  )
  { "ok" => true, "detail" => "HydraDB credentials accepted. TripVault can query the memory store." }
rescue StandardError => e
  { "ok" => false, "detail" => e.message }
end

def mask_secret(value)
  return "" if value.to_s.empty?
  return "set" if value.length < 8

  "#{value[0, 4]}...#{value[-4, 4]}"
end

def env_value(value)
  value.to_s.gsub("\\", "\\\\\\").gsub("\n", "\\n")
end

def normalize_user_id(value)
  cleaned = value.to_s.strip.downcase.gsub(/[^a-z0-9_-]+/, "_").gsub(/\A_+|_+\z/, "")
  cleaned = cleaned[0, 64]
  cleaned.empty? ? "demo_traveler" : cleaned
end

def add_local_memories(user_id, memories)
  current = ($demo_memory_store[user_id] ||= [])
  existing = current.map { |memory| memory["id"] }
  memories.each do |memory|
    next if existing.include?(memory["id"])

    current << memory
    existing << memory["id"]
  end
end

def get_local_memories(user_id)
  $demo_memory_store[user_id] || []
end

def seed_demo_memories(body)
  user_id = normalize_user_id(body.fetch("userId", "demo_traveler"))
  user_name = body.fetch("userName", "Vince").to_s
  logs = []

  add_local_memories(user_id, SEED_MEMORIES)

  unless hydra_configured?
    logs << {
      "step" => "hydradb.ingest",
      "status" => "demo-fallback",
      "endpoint" => "POST /context/ingest",
      "detail" => "HydraDB env vars are missing. Seed memories were stored in the local demo cache only."
    }
    return { "ok" => true, "mode" => "demo-fallback", "memories" => SEED_MEMORIES, "logs" => logs }
  end

  memories = SEED_MEMORIES.map do |memory|
    {
      "id" => "#{user_id}_#{memory["id"]}",
      "title" => memory["title"],
      "text" => memory["text"],
      "infer" => true,
      "user_name" => user_name
    }
  end

  ingest_hydra_memory(user_id, memories, logs)
  { "ok" => true, "mode" => "hydradb", "memories" => SEED_MEMORIES, "logs" => logs }
end

def plan_trip(body)
  started = Time.now
  user_id = normalize_user_id(body.fetch("userId", "demo_traveler"))
  user_name = body.fetch("userName", "Vince").to_s
  prompt = body.fetch("prompt", "").to_s.strip
  raise "Prompt is required." if prompt.empty?

  logs = []
  recall = {
    "ok" => false,
    "context" => format_local_memory_context(get_local_memories(user_id)),
    "memories" => get_local_memories(user_id),
    "raw" => nil
  }

  if hydra_configured?
    recall = query_hydra_memory(user_id, prompt, logs)
  else
    logs << {
      "step" => "hydradb.query",
      "status" => "demo-fallback",
      "endpoint" => "POST /query",
      "detail" => "HydraDB env vars are missing. The agent used local demo memories so the UI remains testable."
    }
  end

  generation =
    if openai_api_key.empty?
      generate_fallback_trip(prompt, user_name, recall["memories"], logs)
    else
      generate_trip_with_openai(prompt, user_name, recall["context"], recall["memories"], logs)
    end

  new_memory = {
    "id" => "#{user_id}_tripvault_turn_#{(Time.now.to_f * 1000).to_i}",
    "title" => "TripVault planning turn: #{generation["itinerary"]["destination"]}",
    "text" => build_interaction_memory(prompt, generation["answer"], generation["itinerary"]),
    "is_markdown" => true,
    "infer" => true,
    "user_name" => user_name
  }

  if hydra_configured?
    ingest_hydra_memory(user_id, [new_memory], logs)
  else
    add_local_memories(user_id, [{ "id" => new_memory["id"], "title" => new_memory["title"], "text" => new_memory["text"] }])
    logs << {
      "step" => "hydradb.ingest",
      "status" => "demo-fallback",
      "endpoint" => "POST /context/ingest",
      "detail" => "HydraDB env vars are missing. The new planning turn was stored in the local demo cache only."
    }
  end

  logs << {
    "step" => "tripvault.total",
    "status" => "complete",
    "latencyMs" => ((Time.now - started) * 1000).to_i,
    "detail" => "Recall, generation, and memory write completed for this planning request."
  }

  {
    "ok" => true,
    "answer" => generation["answer"],
    "itinerary" => generation["itinerary"],
    "memories" => recall["memories"],
    "logs" => logs,
    "hydraConfigured" => hydra_configured?,
    "openaiConfigured" => !openai_api_key.empty?
  }
end

def query_hydra_memory(user_id, query, logs)
  started = Time.now
  envelope = post_json(
    "#{hydra_base_url}/query",
    {
      "Authorization" => "Bearer #{hydra_api_key}",
      "API-Version" => "2",
      "Content-Type" => "application/json"
    },
    {
      "tenant_id" => hydra_tenant_id,
      "sub_tenant_id" => user_id,
      "query" => query,
      "type" => "memory",
      "query_by" => "hybrid",
      "mode" => "thinking",
      "max_results" => 8,
      "recency_bias" => 0.35,
      "graph_context" => true
    }
  )
  data = envelope["data"] || {}
  memories = extract_hydra_memories(data)
  logs << {
    "step" => "hydradb.query",
    "status" => "success",
    "endpoint" => "POST /query",
    "latencyMs" => ((Time.now - started) * 1000).to_i,
    "requestId" => envelope.dig("meta", "request_id"),
    "detail" => "Recalled #{memories.length} memory chunk(s) from HydraDB."
  }
  { "ok" => true, "context" => build_hydra_context_string(data), "memories" => memories, "raw" => data }
rescue StandardError => e
  logs << {
    "step" => "hydradb.query",
    "status" => "error",
    "endpoint" => "POST /query",
    "latencyMs" => ((Time.now - started) * 1000).to_i,
    "detail" => e.message
  }
  fallback = get_local_memories(user_id)
  { "ok" => false, "context" => format_local_memory_context(fallback), "memories" => fallback, "raw" => nil }
end

def ingest_hydra_memory(user_id, memories, logs)
  started = Time.now
  fields = {
    "tenant_id" => hydra_tenant_id,
    "sub_tenant_id" => user_id,
    "type" => "memory",
    "upsert" => "true",
    "memories" => JSON.generate(memories)
  }

  envelope =
    begin
      post_multipart(
        "#{hydra_base_url}/context/ingest",
        {
          "Authorization" => "Bearer #{hydra_api_key}",
          "API-Version" => "2"
        },
        fields
      )
    rescue StandardError => multipart_error
      begin
        post_json(
          "#{hydra_base_url}/context/ingest",
          {
            "Authorization" => "Bearer #{hydra_api_key}",
            "API-Version" => "2",
            "Content-Type" => "application/json"
          },
          fields.merge("memories" => memories, "upsert" => true)
        )
      rescue StandardError
        raise multipart_error
      end
    end

  logs << {
    "step" => "hydradb.ingest",
    "status" => "success",
    "endpoint" => "POST /context/ingest",
    "latencyMs" => ((Time.now - started) * 1000).to_i,
    "requestId" => envelope.dig("meta", "request_id"),
    "detail" => "Queued #{memories.length} memory item(s) for HydraDB indexing."
  }
  true
rescue StandardError => e
  logs << {
    "step" => "hydradb.ingest",
    "status" => "error",
    "endpoint" => "POST /context/ingest",
    "latencyMs" => ((Time.now - started) * 1000).to_i,
    "detail" => e.message
  }
  false
end

def generate_trip_with_openai(prompt, user_name, memory_context, memories, logs)
  started = Time.now
  destination = extract_destination(prompt)
  image_options = DESTINATION_IMAGES.map { |name, url| "#{name}: #{url}" }.join("\n")
  system = "You are TripVault, a consumer travel memory agent. Plan trips using recalled long-term memory. Return only valid JSON with keys answer and itinerary. itinerary must include title, destination, duration, imageUrl, summary, memoryFitScore, rememberedSignals, travelStyle, days, foodNotes, avoid, and nextActions."
  user = "Traveler name: #{user_name}\n\nRecalled HydraDB context:\n#{memory_context}\n\nCurrent request:\n#{prompt}\n\nUse one of these destination image URLs if it matches:\n#{image_options}\nFallback image: #{image_for_destination(destination)}"
  envelope = post_json(
    "https://api.openai.com/v1/chat/completions",
    {
      "Authorization" => "Bearer #{openai_api_key}",
      "Content-Type" => "application/json"
    },
    {
      "model" => openai_model,
      "temperature" => 0.7,
      "messages" => [
        { "role" => "system", "content" => system },
        { "role" => "user", "content" => user }
      ]
    }
  )
  content = envelope.dig("choices", 0, "message", "content").to_s
  normalized = normalize_generated_plan(parse_json_object(content), prompt, user_name, memories, destination)
  logs << {
    "step" => "openai.generate",
    "status" => "success",
    "endpoint" => "POST /v1/chat/completions",
    "latencyMs" => ((Time.now - started) * 1000).to_i,
    "detail" => "Generated itinerary with #{openai_model}."
  }
  normalized
rescue StandardError => e
  logs << {
    "step" => "openai.generate",
    "status" => "fallback",
    "endpoint" => "POST /v1/chat/completions",
    "latencyMs" => ((Time.now - started) * 1000).to_i,
    "detail" => "OpenAI failed: #{e.message}. Used deterministic demo generator."
  }
  generate_fallback_trip(prompt, user_name, memories, [])
end

def generate_fallback_trip(prompt, user_name, memories, logs)
  started = Time.now
  destination = extract_destination(prompt)
  memory_text = memories.map { |memory| memory["text"].to_s }.join(" ")
  has_vegetarian = memory_text.match?(/vegetarian/i)
  hates_early = memory_text.match?(/early/i)
  loves_wandering = memory_text.match?(/wander|alley|market|bookstore|cafe/i)
  duration = prompt[/\b\d+\s*days?\b/i] || "4 days"

  itinerary = {
    "title" => "#{destination} Without Travel Amnesia",
    "destination" => destination,
    "duration" => duration,
    "imageUrl" => image_for_destination(destination),
    "summary" => "#{destination} planned around memory: slower mornings, walkable neighborhoods, vegetarian-friendly food, and atmospheric unscheduled time.",
    "memoryFitScore" => memories.empty? ? 72 : 94,
    "rememberedSignals" => [
      loves_wandering ? "You tend to remember streets, cafes, markets, and texture more than checklist sightseeing." : "You asked for a trip that feels personal rather than generic.",
      hates_early ? "Your past trips work better with slow mornings and one or two anchors per day." : "The plan keeps days paced with flexible blocks.",
      has_vegetarian ? "Your partner is vegetarian, so food stops need real vegetarian strength." : "Food choices are kept flexible and local.",
      "Rome taught us to avoid too much transit and over-reservation."
    ],
    "travelStyle" => ["Slow mornings", "Walkable base", "One strong anchor daily", "Local texture over tourist volume"],
    "days" => fallback_days(destination, hates_early, has_vegetarian),
    "foodNotes" => [
      "Shortlist vegetarian-forward restaurants before booking anything else.",
      "Use markets for flexible lunches where both travelers can build a good meal.",
      "Keep one dinner as the splurge, not every meal."
    ],
    "avoid" => [
      "Early morning departures unless unavoidable",
      "More than two scheduled anchors in one day",
      "Transit-heavy cross-city zigzags",
      "Restaurants where vegetarian food is an afterthought"
    ],
    "nextActions" => [
      "Pick a walkable base neighborhood in #{destination}.",
      "Save 5 cafes or shops near the hotel before adding attractions.",
      "Book one vegetarian-forward dinner and leave the rest flexible.",
      "After the trip, log what actually worked so TripVault evolves."
    ]
  }

  logs << {
    "step" => "tripvault.generate",
    "status" => "demo-fallback",
    "latencyMs" => ((Time.now - started) * 1000).to_i,
    "detail" => "Generated a deterministic itinerary because OPENAI_API_KEY is not configured."
  }

  {
    "answer" => "#{user_name}, I planned this around what TripVault remembers: you prefer slow, walkable trips with local texture, your partner needs vegetarian-friendly food, and the Rome trip taught us not to overbook.",
    "itinerary" => itinerary
  }
end

def fallback_days(destination, hates_early, has_vegetarian)
  [
    {
      "day" => 1,
      "title" => "Arrive, settle, and take the first real walk",
      "morning" => hates_early ? "No early start. Land, check bags, and keep the first block intentionally light." : "Arrive and get oriented with a low-pressure neighborhood loop.",
      "afternoon" => "Base yourself in a walkable #{destination} neighborhood and mark three cafes, bookstores, or small shops nearby.",
      "evening" => "Do a golden-hour wander before dinner, then leave space for a late walk.",
      "memoryHook" => "This uses your Kyoto-style preference for first impressions by foot."
    },
    {
      "day" => 2,
      "title" => "Markets, neighborhoods, and one cultural anchor",
      "morning" => "Start around a food market or cafe street instead of a formal museum queue.",
      "afternoon" => "Pick one cultural anchor, then stop before the day turns into a checklist.",
      "evening" => has_vegetarian ? "Book a vegetarian-forward dinner, then get dessert somewhere casual." : "Choose a neighborhood dinner with room for a spontaneous second stop.",
      "memoryHook" => "The day is built around texture, not itinerary density."
    },
    {
      "day" => 3,
      "title" => "A craft, train, or waterline side quest",
      "morning" => "Keep the morning open for weather, energy, and a slow breakfast.",
      "afternoon" => "Choose one memorable side quest: a local workshop, scenic train, ferry ride, or design shop loop.",
      "evening" => "Save the most atmospheric walk for tonight. No hard reservation unless special.",
      "memoryHook" => "This corrects the Rome problem: fewer reservations, better story potential."
    },
    {
      "day" => 4,
      "title" => "Favorite-neighborhood encore",
      "morning" => "Return to the best neighborhood from earlier instead of forcing a new zone.",
      "afternoon" => "Buy one useful souvenir from a maker, bookshop, market, or stationery store.",
      "evening" => "End with a simple dinner near your base and a final short walk.",
      "memoryHook" => "The plan leaves you with a repeatable place-memory."
    }
  ]
end

def normalize_generated_plan(parsed, prompt, user_name, memories, destination)
  fallback = generate_fallback_trip(prompt, user_name, memories, [])
  return fallback unless parsed.is_a?(Hash) && parsed["itinerary"].is_a?(Hash)

  itinerary = parsed["itinerary"]
  fallback_itinerary = fallback["itinerary"]
  {
    "answer" => parsed["answer"].to_s.empty? ? fallback["answer"] : parsed["answer"],
    "itinerary" => {
      "title" => itinerary["title"] || fallback_itinerary["title"],
      "destination" => itinerary["destination"] || fallback_itinerary["destination"],
      "duration" => itinerary["duration"] || fallback_itinerary["duration"],
      "imageUrl" => itinerary["imageUrl"] || image_for_destination(destination),
      "summary" => itinerary["summary"] || fallback_itinerary["summary"],
      "memoryFitScore" => clamp_number(itinerary["memoryFitScore"], 0, 100, fallback_itinerary["memoryFitScore"]),
      "rememberedSignals" => ensure_string_list(itinerary["rememberedSignals"], fallback_itinerary["rememberedSignals"]),
      "travelStyle" => ensure_string_list(itinerary["travelStyle"], fallback_itinerary["travelStyle"]),
      "days" => normalize_days(itinerary["days"], fallback_itinerary["days"]),
      "foodNotes" => ensure_string_list(itinerary["foodNotes"], fallback_itinerary["foodNotes"]),
      "avoid" => ensure_string_list(itinerary["avoid"], fallback_itinerary["avoid"]),
      "nextActions" => ensure_string_list(itinerary["nextActions"], fallback_itinerary["nextActions"])
    }
  }
end

def normalize_days(value, fallback)
  return fallback unless value.is_a?(Array) && !value.empty?

  days = value.first(7).each_with_index.map do |day, index|
    next unless day.is_a?(Hash)

    {
      "day" => Integer(day["day"] || index + 1),
      "title" => day["title"] || "Day #{index + 1}",
      "morning" => day["morning"] || "Flexible morning.",
      "afternoon" => day["afternoon"] || "One main anchor.",
      "evening" => day["evening"] || "Easy evening nearby.",
      "memoryHook" => day["memoryHook"] || "Paced using recalled travel memory."
    }
  end.compact
  days.empty? ? fallback : days
end

def build_interaction_memory(prompt, answer, itinerary)
  [
    "# TripVault interaction",
    "",
    "## User request",
    prompt,
    "",
    "## Agent response",
    answer,
    "",
    "## Itinerary generated",
    "- Destination: #{itinerary["destination"]}",
    "- Duration: #{itinerary["duration"]}",
    "- Memory fit score: #{itinerary["memoryFitScore"]}",
    "- Travel style: #{itinerary["travelStyle"].join(", ")}",
    "- Avoid: #{itinerary["avoid"].join(", ")}",
    "",
    "## Learned signal",
    "The traveler engaged with a #{itinerary["destination"]} plan optimized around #{itinerary["travelStyle"].join(", ")}. Future planning should remember which constraints and day structures were used."
  ].join("\n")
end

def build_hydra_context_string(data)
  lines = []
  graph = data["graph_context"] || {}
  lines << "Graph synthesis: #{graph["synthesis_context"]}" if graph["synthesis_context"]
  (data["chunks"] || []).each_with_index do |chunk, index|
    title = chunk["source_title"] || chunk["title"] || "Memory #{index + 1}"
    text = chunk["chunk_content"] || chunk["text"] || ""
    lines << "Memory #{index + 1} - #{title}: #{text}"
  end
  lines.join("\n\n")
end

def extract_hydra_memories(data)
  (data["chunks"] || []).each_with_index.map do |chunk, index|
    {
      "id" => chunk["id"] || chunk["chunk_uuid"] || "hydra_memory_#{index + 1}",
      "title" => chunk["source_title"] || "HydraDB Memory #{index + 1}",
      "text" => chunk["chunk_content"] || "",
      "score" => chunk["relevancy_score"],
      "sourceType" => chunk["source_type"] || "memory"
    }
  end
end

def format_local_memory_context(memories)
  memories.each_with_index.map { |memory, index| "Memory #{index + 1}: #{memory["text"]}" }.join("\n\n")
end

def post_json(url, headers, payload)
  uri = URI(url)
  request = Net::HTTP::Post.new(uri)
  headers.each { |key, value| request[key] = value }
  request.body = JSON.generate(payload)
  perform_json_request(uri, request)
end

def post_multipart(url, headers, fields)
  uri = URI(url)
  boundary = "----TripVault#{SecureRandom.hex(16)}"
  request = Net::HTTP::Post.new(uri)
  headers.each { |key, value| request[key] = value }
  request["Content-Type"] = "multipart/form-data; boundary=#{boundary}"
  request.body = fields.map do |name, value|
    "--#{boundary}\r\nContent-Disposition: form-data; name=\"#{name}\"\r\n\r\n#{value}\r\n"
  end.join + "--#{boundary}--\r\n"
  perform_json_request(uri, request)
end

def perform_json_request(uri, request)
  http = Net::HTTP.new(uri.host, uri.port)
  http.use_ssl = uri.scheme == "https"
  http.open_timeout = 10
  http.read_timeout = 30
  response = http.request(request)
  body = response.body.to_s
  raise "HTTP #{response.code}: #{body}" unless response.code.to_i.between?(200, 299)

  body.empty? ? {} : JSON.parse(body)
end

def parse_json_object(text)
  JSON.parse(text)
rescue JSON::ParserError
  match = text.to_s.match(/\{.*\}/m)
  return nil unless match

  JSON.parse(match[0])
rescue JSON::ParserError
  nil
end

def extract_destination(prompt)
  known = ["Lisbon", "Tokyo", "Kyoto", "Barcelona", "Mexico City", "Paris", "Iceland", "New York", "Rome", "Seoul", "Copenhagen", "Amsterdam"]
  lower = prompt.downcase
  known.find { |place| lower.include?(place.downcase) } || prompt[/\b(?:to|in|for)\s+([A-Z][A-Za-z]+(?:\s+[A-Z][A-Za-z]+)?)/, 1] || "Lisbon"
end

def image_for_destination(destination)
  lower = destination.to_s.downcase
  match = DESTINATION_IMAGES.find { |name, _url| lower.include?(name) }
  match ? match[1] : "https://images.unsplash.com/photo-1500530855697-b586d89ba3ee?auto=format&fit=crop&w=1500&q=80"
end

def ensure_string_list(value, fallback)
  return fallback unless value.is_a?(Array)

  cleaned = value.select { |item| item.is_a?(String) && !item.strip.empty? }.map(&:strip)
  cleaned.empty? ? fallback : cleaned
end

def clamp_number(value, min, max, fallback)
  number = Integer(value)
  [[number, min].max, max].min
rescue ArgumentError, TypeError
  fallback
end

def send_json(res, payload, status = 200)
  res.status = status
  res["Content-Type"] = "application/json; charset=utf-8"
  res["Cache-Control"] = "no-store"
  res.body = JSON.generate(payload)
end

def read_json(req)
  body = req.body.to_s
  body.empty? ? {} : JSON.parse(body)
end

server = WEBrick::HTTPServer.new(
  Port: PORT,
  DocumentRoot: PUBLIC_DIR,
  DirectoryIndex: ["index.html"],
  AccessLog: [],
  Logger: WEBrick::Log.new($stderr, WEBrick::Log::WARN)
)

server.mount_proc "/api/status" do |_req, res|
  send_json(res, config_status)
end

server.mount_proc "/api/config" do |req, res|
  if req.request_method == "GET"
    send_json(res, config_status)
  elsif req.request_method == "POST"
    send_json(res, save_config(read_json(req)))
  else
    send_json(res, { "error" => "Method not allowed" }, 405)
  end
rescue StandardError => e
  send_json(res, { "error" => e.message }, 500)
end

server.mount_proc "/api/seed" do |req, res|
  if req.request_method != "POST"
    send_json(res, { "error" => "Method not allowed" }, 405)
  else
    send_json(res, seed_demo_memories(read_json(req)))
  end
rescue StandardError => e
  send_json(res, { "error" => e.message }, 500)
end

server.mount_proc "/api/plan" do |req, res|
  if req.request_method != "POST"
    send_json(res, { "error" => "Method not allowed" }, 405)
  else
    send_json(res, plan_trip(read_json(req)))
  end
rescue StandardError => e
  send_json(res, { "error" => e.message }, 500)
end

trap("INT") { server.shutdown }
trap("TERM") { server.shutdown }

puts "TripVault running at http://localhost:#{PORT}"
server.start
