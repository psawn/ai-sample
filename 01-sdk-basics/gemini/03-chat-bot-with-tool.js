// =======================================================================
// GEMINI - CHATBOT ĐẶT VÉ MÁY BAY CÓ TOOL (FUNCTION CALLING)
//
// Mục đích: chatbot tự tra chuyến bay và đặt vé bằng tool, thay vì tự bịa câu trả lời.
//
// Từ cần biết:
// - functionDeclarations: tên, mô tả, tham số của các tool, để Gemini biết có thể gọi tool nào.
// - functionCall: yêu cầu gọi tool do Gemini viết, VD getFlightInfo({ destination: "Đà Nẵng" }).
//   Gemini không tự chạy tool, app chạy rồi gửi kết quả lại.
// - functionResponse: kết quả tool mà app gửi lại cho Gemini.
// - history: biến lưu cả cuộc chat, gồm câu hỏi, câu trả lời, functionCall và functionResponse.
// - contents: bản sao của history, dùng để gửi cho Gemini.
//   contents chỉ có kết quả getFlightInfo của 3 câu hỏi gần nhất. Kết quả cũ hơn bị thay bằng 1 câu ngắn.
//   history thì vẫn giữ đủ mọi kết quả.
//
// Luồng xử lý 1 câu hỏi:
//   1. Câu hỏi của user → lưu vào history.
//   2. history → clearOldFlightInfo → contents → Gemini.
//   3. Gemini trả functionCall → app lưu functionCall, chạy tool, lưu kết quả vào history → quay lại bước 2.
//   4. Gemini trả text → app in ra và lưu vào history.
//
// VD user hỏi 1 câu "Chuyến đi Tokyo?" thì app gọi Gemini 2 lần:
// - Lần 1: Gemini đọc câu hỏi, rồi yêu cầu gọi getFlightInfo.
// - Lần 2: Gemini đọc danh sách chuyến bay, rồi viết câu trả lời.
//
// Cách chạy (từ thư mục gốc của repo): node 01-sdk-basics/gemini/03-chat-bot-with-tool.js
// Log in ra cả contents và history, để so phần gửi cho Gemini với phần đã lưu.
//
// Bản LangChain cùng ví dụ: ../../03-langchain/10-functions-tools-agents/extra-flight-booking-tool-calling.js.
// =======================================================================

require("dotenv").config();
const readline = require("readline");

const { GoogleGenerativeAI, SchemaType } = require("@google/generative-ai");

const API_KEY = process.env.GEMINI_API_KEY;
const MODEL_NAME = "gemini-3.5-flash";

/** Ngày hôm nay theo giờ Việt Nam, dạng YYYY-MM-DD. */
function getToday() {
  return new Date().toLocaleDateString("en-CA", {
    timeZone: "Asia/Ho_Chi_Minh",
  });
}

const SYSTEM_INSTRUCTION =
  `You are a helpful flight booking assistant. Help users look up flights and book tickets. Always answer in Vietnamese. Today's date is ${getToday()}.`;
// App gọi Gemini tối đa 5 lần cho 1 câu hỏi. Nếu không giới hạn, Gemini có thể yêu cầu gọi tool mãi không dừng.
const MAX_TOOL_STEPS = 5;
// Mỗi lần gọi Gemini chờ tối đa 60 giây.
const GEMINI_TIMEOUT_MS = 60_000;

// Chỉ gửi cho Gemini kết quả getFlightInfo của 3 câu hỏi gần nhất.
// VD user đang hỏi câu 4:
//   Câu 1: Đà Nẵng    → không gửi kết quả
//   Câu 2: Phú Quốc   → gửi
//   Câu 3: Nha Trang  → gửi
//   Câu 4: Tokyo      → gửi
// Kết quả bookFlight thì luôn gửi.
const KEEP_QUESTIONS = 3;

// Chuyến bay giả lập. Key: điểm đến, viết thường, có dấu.
// "Da Nang" (không dấu) không khớp "đà nẵng" -> không tìm thấy.
// Mỗi điểm đến có nhiều chuyến với giờ khởi hành khác nhau trong ngày.
const MOCK_FLIGHTS = {
  "đà nẵng": [
    {
      flightNumber: "VN204",
      airline: "Vietnam Airlines",
      price: 1500000,
      duration: "1h20p",
      departureTime: "06:00",
    },
    {
      flightNumber: "VN206",
      airline: "Vietnam Airlines",
      price: 1650000,
      duration: "1h20p",
      departureTime: "12:30",
    },
    {
      flightNumber: "VJ640",
      airline: "VietJet Air",
      price: 1400000,
      duration: "1h15p",
      departureTime: "18:45",
    },
  ],
  "phú quốc": [
    {
      flightNumber: "VJ642",
      airline: "VietJet Air",
      price: 1800000,
      duration: "2h",
      departureTime: "07:15",
    },
    {
      flightNumber: "QH1142",
      airline: "Bamboo Airways",
      price: 1950000,
      duration: "2h05p",
      departureTime: "14:00",
    },
    {
      flightNumber: "VJ648",
      airline: "VietJet Air",
      price: 1700000,
      duration: "2h",
      departureTime: "20:30",
    },
  ],
  "nha trang": [
    {
      flightNumber: "QH301",
      airline: "Bamboo Airways",
      price: 1400000,
      duration: "1h10p",
      departureTime: "05:45",
    },
    {
      flightNumber: "VN360",
      airline: "Vietnam Airlines",
      price: 1550000,
      duration: "1h10p",
      departureTime: "11:20",
    },
    {
      flightNumber: "QH305",
      airline: "Bamboo Airways",
      price: 1350000,
      duration: "1h10p",
      departureTime: "19:00",
    },
  ],
  tokyo: [
    {
      flightNumber: "VN300",
      airline: "Vietnam Airlines",
      price: 12000000,
      duration: "5h30p",
      departureTime: "08:00",
    },
    {
      flightNumber: "VN302",
      airline: "Vietnam Airlines",
      price: 11500000,
      duration: "5h35p",
      departureTime: "23:10",
    },
  ],
  singapore: [
    {
      flightNumber: "VJ800",
      airline: "VietJet Air",
      price: 3500000,
      duration: "1h50p",
      departureTime: "09:30",
    },
    {
      flightNumber: "VJ802",
      airline: "VietJet Air",
      price: 3800000,
      duration: "1h50p",
      departureTime: "16:15",
    },
    {
      flightNumber: "TR802",
      airline: "Scoot",
      price: 3300000,
      duration: "1h55p",
      departureTime: "21:40",
    },
  ],
};

/**
 * Đưa các cách gõ khác nhau về cùng 1 dạng, để so sánh được.
 *
 * - "ĐÀ NẴNG"       → "đà nẵng"
 * - "  Đà   Nẵng "  → "đà nẵng"
 */
function normalizeText(text) {
  return String(text)
    // Máy có thể lưu chữ "à" thành 1 ký tự, hoặc 2 ký tự: "a" và dấu huyền. NFC đổi về cùng 1 kiểu.
    .normalize("NFC")
    .trim()
    .replace(/\s+/g, " ")
    .toLowerCase();
}

/** Lấy các chuyến bay tới 1 điểm đến. Không có thì trả mảng rỗng. */
function findFlights(destination) {
  const key = normalizeText(destination);
  return Object.hasOwn(MOCK_FLIGHTS, key) ? MOCK_FLIGHTS[key] : [];
}

/** Kiểm tra ngày đúng dạng YYYY-MM-DD và có thật. VD "2027-02-29" sai, vì tháng 2/2027 chỉ có 28 ngày. */
function isValidDate(date) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  const parsed = new Date(`${date}T00:00:00Z`);
  return (
    !Number.isNaN(parsed.getTime()) &&
    parsed.toISOString().slice(0, 10) === date
  );
}

/**
 * Giả lập tra cứu các chuyến bay theo điểm đến.
 *
 * Không tìm thấy thì trả `found: false`, để Gemini báo lại cho user.
 */
function getFlightInfo({ destination }) {
  const flights = findFlights(destination);
  if (flights.length === 0) {
    return {
      found: false,
      message: `Không tìm thấy chuyến bay tới "${destination}".`,
    };
  }
  return { found: true, destination, flights };
}

// Vé đã đặt. Key gồm hành khách, chuyến bay, ngày bay.
const bookings = new Map();

/**
 * Giả lập đặt vé, trả mã đặt chỗ (`bookingId`).
 *
 * - Thiếu thông tin, VD thiếu số hiệu chuyến bay → báo lỗi để Gemini hỏi lại user, không tự chọn chuyến.
 * - Vé đã đặt rồi → trả lại vé cũ, không đặt thêm.
 *
 * Gemini có thể gọi bookFlight 2 lần cho cùng 1 vé.
 * VD user gửi lại yêu cầu đặt vé vì chưa thấy mã đặt chỗ.
 */
function bookFlight({ destination, date, passengerName, flightNumber }) {
  const isMissing = [destination, date, passengerName, flightNumber].some(
    (value) => typeof value !== "string" || !value.trim(),
  );
  if (isMissing) {
    return {
      success: false,
      message:
        "Chưa đặt vé vì thiếu thông tin. Cần đủ: điểm đến, ngày bay, tên hành khách, số hiệu chuyến bay. Hãy hỏi lại user phần còn thiếu.",
    };
  }

  if (!isValidDate(date) || date < getToday()) {
    return {
      success: false,
      message: `Chưa đặt vé vì ngày bay "${date}" không hợp lệ. Ngày bay phải có thật, từ ${getToday()} trở đi, định dạng YYYY-MM-DD.`,
    };
  }

  const flights = findFlights(destination);
  if (flights.length === 0) {
    return {
      success: false,
      message: `Không có chuyến bay tới "${destination}" để đặt.`,
    };
  }

  const flight = flights.find(
    (f) => normalizeText(f.flightNumber) === normalizeText(flightNumber),
  );

  if (!flight) {
    return {
      success: false,
      message: `Không tìm thấy chuyến bay "${flightNumber}" tới "${destination}".`,
    };
  }

  const bookingKey = JSON.stringify(
    [passengerName, flight.flightNumber, date].map(normalizeText),
  );
  if (bookings.has(bookingKey)) return bookings.get(bookingKey);

  const booking = {
    success: true,
    bookingId: `BK${String(bookings.size + 1).padStart(6, "0")}`,
    destination,
    date,
    passengerName,
    flightNumber: flight.flightNumber,
    airline: flight.airline,
    price: flight.price,
    departureTime: flight.departureTime,
  };
  bookings.set(bookingKey, booking);
  return booking;
}

const genAI = new GoogleGenerativeAI(API_KEY);

// Gemini đọc description để quyết định khi nào gọi tool nào, nên description phải rõ ràng.
const model = genAI.getGenerativeModel({
  model: MODEL_NAME,
  systemInstruction: SYSTEM_INSTRUCTION,
  generationConfig: {
    temperature: 0.7,
  },
  tools: [
    {
      functionDeclarations: [
        {
          name: "getFlightInfo",
          description:
            "Tra cứu danh sách các chuyến bay (giả lập) theo địa điểm muốn đến, kèm giờ khởi hành khác nhau trong ngày.",
          parameters: {
            type: SchemaType.OBJECT,
            properties: {
              destination: {
                type: SchemaType.STRING,
                description: "Địa điểm muốn đến, ví dụ: Đà Nẵng, Tokyo.",
              },
            },
            required: ["destination"],
          },
        },
        {
          name: "bookFlight",
          description:
            "Đặt vé máy bay (giả lập) cho 1 chuyến bay cụ thể. Chưa biết số hiệu chuyến bay thì gọi getFlightInfo trước. User chưa nói rõ muốn chuyến nào thì hỏi lại user, không tự chọn.",
          parameters: {
            type: SchemaType.OBJECT,
            properties: {
              destination: {
                type: SchemaType.STRING,
                description: "Địa điểm muốn đến.",
              },
              date: {
                type: SchemaType.STRING,
                description: "Ngày khởi hành, định dạng YYYY-MM-DD.",
              },
              passengerName: {
                type: SchemaType.STRING,
                description: "Tên hành khách.",
              },
              flightNumber: {
                type: SchemaType.STRING,
                description:
                  "Số hiệu chuyến bay user đã chọn, lấy từ kết quả getFlightInfo. Ví dụ: VN204.",
              },
            },
            required: ["destination", "date", "passengerName", "flightNumber"],
          },
        },
      ],
    },
  ],
}, { timeout: GEMINI_TIMEOUT_MS });

const rl = readline.createInterface({
  input: process.stdin,
  output: process.stdout,
});

// Tên hàm ở đây phải trùng với name khai báo trong functionDeclarations.
const availableFunctions = {
  getFlightInfo,
  bookFlight,
};

// Lịch sử của cuộc chat đang chạy trong terminal.
// App có nhiều user thì mỗi cuộc chat phải có history riêng. Nếu dùng chung, user này có thể thấy tên và vé của user khác.
let history = [];

const LOG_COLORS = {
  sent: 36, // xanh lơ
  toolCall: 33, // vàng
  toolResult: 35, // tím
  answer: 32, // xanh lá
  saved: 34, // xanh dương
};

function logTitle(title, color) {
  const line = `\n━━━ ${title} ${"━".repeat(Math.max(0, 60 - title.length))}`;
  console.log(process.stdout.isTTY ? `\x1b[${color}m${line}\x1b[0m` : line);
}

/** In nguyên mảng message dạng JSON, không rút gọn. */
function logMessages(messages) {
  console.log(JSON.stringify(messages, null, 2));
}

function addMessage(role, text) {
  history.push({
    role,
    parts: [{ text }],
  });
}

/**
 * Tạo contents, tức bản sao của history để gửi cho Gemini:
 *
 * - getFlightInfo: giữ kết quả của 3 câu hỏi gần nhất, cũ hơn thì thay bằng 1 câu ngắn. Gemini cần thì tra lại.
 * - bookFlight: luôn giữ, để Gemini biết vé nào đã đặt.
 * - Câu hỏi: luôn giữ, vì tool không tra lại được điều user đã nói, VD "tôi chỉ bay buổi sáng".
 * - Câu trả lời: luôn giữ, vì user có thể hỏi tiếp, VD "đặt chuyến thứ hai".
 *
 * Không xóa hẳn kết quả cũ. Mỗi functionCall phải có functionResponse đi kèm, nếu không Gemini báo lỗi.
 */
function clearOldFlightInfo() {
  // Kết quả tool cũng có role "user". Phải có text thì mới là câu user hỏi.
  const questionIndexes = history.flatMap((message, index) =>
    message.role === "user" && message.parts.some((part) => part.text)
      ? [index]
      : [],
  );
  const keepFrom = questionIndexes.at(-KEEP_QUESTIONS) ?? 0;

  return history.map((message, index) => {
    if (index >= keepFrom) return message;
    return {
      ...message,
      parts: message.parts.map((part) =>
        part.functionResponse?.name === "getFlightInfo"
          ? {
              functionResponse: {
                name: "getFlightInfo",
                response: {
                  note: "Old result removed. Call getFlightInfo again if you need it.",
                },
              },
            }
          : part,
      ),
    };
  });
}

/**
 * Lấy câu trả lời của Gemini cho câu user vừa hỏi. App có thể phải gọi Gemini nhiều lần:
 *
 * 1. Gửi contents cho Gemini.
 * 2. Gemini yêu cầu gọi tool → app chạy tool, lưu kết quả vào history, rồi quay lại bước 1.
 * 3. Gemini trả lời bằng text → trả text đó về, kết thúc.
 *
 * App đã gọi đủ `MAX_TOOL_STEPS` lần mà Gemini vẫn yêu cầu gọi tool thì báo lỗi.
 */
async function askGemini() {
  const questionNumber = history.filter(
    (message) =>
      message.role === "user" && message.parts.some((part) => part.text),
  ).length;

  for (let step = 0; step < MAX_TOOL_STEPS; step++) {
    const contents = clearOldFlightInfo();
    const sentPart = step === 0 ? "gửi câu hỏi" : "gửi thêm kết quả tool";
    logTitle(
      `CÂU HỎI ${questionNumber} - APP GỌI LLM LẦN ${step + 1} (${sentPart})`,
      LOG_COLORS.sent,
    );
    logMessages(contents);

    const result = await model.generateContent({ contents });
    const calls = result.response.functionCalls();

    if (!calls || calls.length === 0) {
      const answer = result.response.text();
      // Gemini có thể trả nội dung rỗng, VD khi viết functionCall sai cú pháp (MALFORMED_FUNCTION_CALL).
      if (!answer.trim()) {
        const reason = result.response.candidates?.[0]?.finishReason;
        throw new Error(`Gemini trả về nội dung rỗng (${reason ?? "không rõ lý do"}).`);
      }
      return answer;
    }

    // Đã hết lượt gọi Gemini thì không chạy tool nữa.
    // Nếu vẫn chạy bookFlight, vé được đặt nhưng Gemini không còn lượt để báo cho user.
    if (step === MAX_TOOL_STEPS - 1) break;

    // Gemini có thể yêu cầu nhiều tool cùng lúc.
    // Tên tool không tồn tại thì gửi lỗi cho Gemini để Gemini tự sửa, không dừng chương trình.
    const toolResponses = calls.map((call) => {
      logTitle("LLM YÊU CẦU GỌI TOOL", LOG_COLORS.toolCall);
      console.log(`${call.name}(${JSON.stringify(call.args)})`);

      const fn = Object.hasOwn(availableFunctions, call.name)
        ? availableFunctions[call.name]
        : null;
      const output = fn
        ? fn(call.args ?? {})
        : { error: `Không tìm thấy tool "${call.name}"` };
      logTitle(`KẾT QUẢ TOOL ${call.name}`, LOG_COLORS.toolResult);
      console.log(output);
      return { functionResponse: { name: call.name, response: output } };
    });

    // Lưu nguyên content của Gemini, vì content có thoughtSignature.
    // thoughtSignature là đoạn mã Gemini gửi kèm functionCall, và yêu cầu gửi lại ở lần gọi sau.
    history.push(result.response.candidates[0].content);
    // Gemini không có role "tool", nên kết quả tool dùng role "user".
    history.push({ role: "user", parts: toolResponses });
  }

  throw new Error("Gemini yêu cầu gọi tool quá nhiều lần cho 1 câu hỏi.");
}

/** Lấy các vé đã đặt thành công trong các message này. */
function getBookedTickets(messages) {
  return messages
    .flatMap((message) => message.parts)
    .map((part) => part.functionResponse)
    .filter((result) => result?.name === "bookFlight" && result.response.success)
    .map((result) => result.response);
}

function chat() {
  rl.question("\nBạn: ", async (input) => {
    if (input.trim().toLowerCase() === "exit") {
      console.log("\nTạm biệt!");
      rl.close();
      return;
    }

    const historyLengthBeforeTurn = history.length;
    addMessage("user", input);

    try {
      const answer = await askGemini();
      addMessage("model", answer);

      logTitle("LLM TRẢ LỜI", LOG_COLORS.answer);
      console.log(answer);
    } catch (error) {
      console.error("Lỗi:", error.message ?? error);

      const tickets = getBookedTickets(history.slice(historyLengthBeforeTurn));
      if (tickets.length > 0) {
        // Vé đã đặt rồi thì phải báo cho user và giữ lại trong history, để Gemini biết vé này đã có.
        const list = tickets
          .map((t) => `${t.bookingId} (${t.flightNumber}, ${t.date}, ${t.passengerName})`)
          .join("; ");
        const notice = `Vé đã đặt thành công: ${list}. Sau đó hệ thống bị lỗi nên chưa trả lời hết câu hỏi.`;
        addMessage("model", notice);
        console.log(notice);
      } else {
        // Chưa đặt vé nào thì bỏ cả câu hỏi bị lỗi khỏi history. User hỏi lại là được.
        history = history.slice(0, historyLengthBeforeTurn);
      }
    }

    logTitle("history ĐÃ LƯU", LOG_COLORS.saved);
    logMessages(history);

    chat();
  });
}

console.log("===== Gemini Chatbot with Tools =====");
console.log("Gõ 'exit' để thoát.");

chat();
