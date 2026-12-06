
import type { Metadata } from "next";
import Link from "next/link";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Patient Privacy Notice | PharmacyAppointments",
  description:
    "Patient privacy and personal information protection notice.",
};

export default function PrivacyPage() {
  const organisation =
    process.env.PA_RESPONSIBLE_PARTY_NAME || "";

  const address =
    process.env.PA_RESPONSIBLE_PARTY_ADDRESS || "";

  const privacyEmail =
    process.env.PA_PRIVACY_CONTACT_EMAIL || "";

  const retentionPolicy =
    process.env.PA_RETENTION_POLICY || "";

  const transferPolicy =
    process.env.PA_DATA_TRANSFER_NOTICE || "";

  const approved =
    process.env.PA_PRIVACY_NOTICE_APPROVED === "true";

  const ready = Boolean(
    organisation &&
    address &&
    privacyEmail &&
    retentionPolicy &&
    transferPolicy &&
    approved
  );

  const headingStyle = {
    color: "#075e59",
    fontSize: "21px",
    fontWeight: 700,
    marginTop: "32px",
    marginBottom: "12px",
  };

  const paragraphStyle = {
    fontSize: "15px",
    lineHeight: 1.8,
    marginBottom: "14px",
  };

  const listStyle = {
    paddingLeft: "24px",
    fontSize: "15px",
    lineHeight: 1.9,
    marginBottom: "16px",
  };

  return (
    <main
      style={{
        minHeight: "100vh",
        background: "#f4f8f8",
        color: "#263838",
        padding: "30px 16px",
        fontFamily: "Arial, Helvetica, sans-serif",
      }}
    >
      <div
        style={{
          maxWidth: "960px",
          margin: "0 auto",
        }}
      >
        <Link
          href="/"
          style={{
            color: "#075e59",
            textDecoration: "none",
            fontWeight: 600,
          }}
        >
          ← Return to PharmacyAppointments
        </Link>

        {/* HEADER */}

        <header
          style={{
            marginTop: "22px",
            background:
              "linear-gradient(135deg, #064e49, #087f8c)",
            color: "#ffffff",
            padding: "38px 30px",
            borderRadius: "18px",
          }}
        >
          <div
            style={{
              fontSize: "28px",
              fontWeight: 800,
            }}
          >
            PharmacyAppointments
          </div>

          <p
            style={{
              color: "#d1f1ed",
              marginTop: "8px",
              fontSize: "15px",
            }}
          >
            South Africa · Community Pharmacy Healthcare
          </p>

          <h1
            style={{
              fontSize: "34px",
              marginTop: "28px",
              marginBottom: "10px",
            }}
          >
            Patient Privacy Notice
          </h1>

          <p style={{ color: "#e0f2f1" }}>
            Protection of Personal Information Act
            (POPIA)
          </p>

          <p
            style={{
              fontSize: "13px",
              marginTop: "20px",
              color: "#d1f1ed",
            }}
          >
            Privacy Notice Version 1.0
          </p>
        </header>

        {/* PRIVACY CONTENT */}

        <article
          style={{
            background: "#ffffff",
            borderRadius: "18px",
            padding: "32px 26px",
            marginTop: "24px",
            border: "1px solid #dce8e6",
            boxShadow: "0 4px 18px rgba(0,0,0,0.04)",
          }}
        >
          {!ready && (
            <div
              role="alert"
              style={{
                padding: "18px",
                background: "#fff7ed",
                border: "1px solid #fed7aa",
                borderRadius: "10px",
                color: "#9a3412",
                marginBottom: "24px",
                lineHeight: 1.7,
              }}
            >
              <strong>Draft privacy notice</strong>
              <br />
              This notice is awaiting completion and
              approval. Do not submit real patient
              information while this notice remains
              in draft status.
            </div>
          )}

          <div
            style={{
              background: "#edf8f5",
              borderLeft: "5px solid #087f75",
              padding: "20px",
              borderRadius: "8px",
              lineHeight: 1.8,
            }}
          >
            <strong>Your privacy matters.</strong>
            <p style={{ marginBottom: 0 }}>
              PharmacyAppointments facilitates access
              to healthcare services at participating
              community pharmacies in South Africa.
              This notice explains how personal
              information is collected, used, stored
              and shared when you request an
              appointment.
            </p>
          </div>

          <h2 style={headingStyle}>
            1. Who is responsible for your information?
          </h2>

          <p style={paragraphStyle}>
            PharmacyAppointments is an online
            healthcare appointment booking platform.
          </p>

          <p style={paragraphStyle}>
            <strong>Responsible party:</strong>{" "}
            {organisation || "To be confirmed"}
          </p>

          <p style={paragraphStyle}>
            <strong>Business address:</strong>{" "}
            {address || "To be confirmed"}
          </p>

          <p style={paragraphStyle}>
            Participating pharmacies are responsible
            for the healthcare services they provide
            and for their own clinical records.
          </p>

          <h2 style={headingStyle}>
            2. Personal information we collect
          </h2>

          <p style={paragraphStyle}>
            Depending on your appointment and funding
            requirements, we may collect:
          </p>

          <ul style={listStyle}>
            <li>First name and surname</li>
            <li>Date of birth</li>
            <li>South African identity number</li>
            <li>Passport number and country of issue</li>
            <li>Mobile telephone number</li>
            <li>Email address</li>
            <li>Selected pharmacy</li>
            <li>Requested healthcare services</li>
            <li>Requested appointment date and time</li>
            <li>Medical scheme and membership details</li>
            <li>Medical scheme dependent code</li>
            <li>Department of Health folder number</li>
            <li>Appointment status and booking reference</li>
            <li>Privacy notice acknowledgement</li>
          </ul>

          <p style={paragraphStyle}>
            Information is ordinarily collected directly
            from you or from a person authorised to
            request an appointment on your behalf.
          </p>

          <h2 style={headingStyle}>
            3. Healthcare and sensitive information
          </h2>

          <p style={paragraphStyle}>
            The healthcare services available through
            participating pharmacies may include:
          </p>

          <div
            style={{
              display: "grid",
              gridTemplateColumns:
                "repeat(auto-fit, minmax(220px, 1fr))",
              gap: "12px",
              marginBottom: "20px",
            }}
          >
            {[
              "💊 Family Planning",
              "💉 Immunisations",
              "🛡️ HIV PrEP and PEP",
              "❤️ HPV Screening",
            ].map((service) => (
              <div
                key={service}
                style={{
                  background: "#f0f8f7",
                  border: "1px solid #d5e8e4",
                  borderRadius: "10px",
                  padding: "16px",
                  fontWeight: 600,
                  color: "#075e59",
                }}
              >
                {service}
              </div>
            ))}
          </div>

          <p style={paragraphStyle}>
            Your choice of healthcare service may reveal
            sensitive information about your health.
            Such information requires additional
            protection and may only be processed where
            permitted under POPIA.
          </p>

          <h2 style={headingStyle}>
            4. Why we collect your information
          </h2>

          <ul style={listStyle}>
            <li>Register and identify patients.</li>
            <li>Process healthcare appointment requests.</li>
            <li>Communicate with your selected pharmacy.</li>
            <li>Facilitate appointment confirmations.</li>
            <li>Manage cancellations and rescheduling.</li>
            <li>
              Facilitate applicable healthcare funding
              and eligibility enquiries.
            </li>
            <li>
              Maintain necessary operational and
              appointment records.
            </li>
            <li>
              Meet applicable legal and regulatory
              obligations.
            </li>
            <li>Protect the platform against misuse.</li>
          </ul>

          <h2 style={headingStyle}>
            5. Required and optional information
          </h2>

          <p style={paragraphStyle}>
            Certain information is required to process
            an appointment request, including your
            name, date of birth, selected healthcare
            service and preferred appointment date.
          </p>

          <p style={paragraphStyle}>
            Identification and funding information
            may be required depending on the options
            you select. Where no identity document is
            available, the booking form provides an
            alternative identification option.
          </p>

          <p style={paragraphStyle}>
            If required information is not provided,
            we may be unable to process your online
            appointment. You may contact the pharmacy
            directly for assistance.
          </p>

          <h2 style={headingStyle}>
            6. Lawful processing of information
          </h2>

          <p style={paragraphStyle}>
            Personal information must be processed
            on an applicable lawful basis under POPIA,
            including where necessary to facilitate
            services requested by you, comply with a
            legal obligation, or where valid consent
            has been obtained.
          </p>

          <p style={paragraphStyle}>
            Health information and other special
            personal information are subject to
            additional legal requirements.
          </p>

          <p style={paragraphStyle}>
            Acknowledging this notice confirms that
            you have had an opportunity to read it.
            It does not replace any separate consent
            required by law or clinical informed consent.
          </p>

          <h2 style={headingStyle}>
            7. Sharing your information
          </h2>

          <p style={paragraphStyle}>
            Where necessary and lawfully permitted,
            personal information may be shared with:
          </p>

          <ul style={listStyle}>
            <li>Your selected community pharmacy.</li>
            <li>Authorised healthcare professionals.</li>
            <li>
              Relevant medical schemes or healthcare
              funding administrators.
            </li>
            <li>
              Relevant public healthcare authorities.
            </li>
            <li>
              Authorised technology and hosting
              service providers.
            </li>
            <li>
              Regulatory authorities where disclosure
              is legally required.
            </li>
          </ul>

          <p style={paragraphStyle}>
            A booking request is not confirmation
            of medical scheme benefits, payment
            authorisation or acceptance of a claim.
          </p>

          <h2 style={headingStyle}>
            8. Information security and confidentiality
          </h2>

          <p style={paragraphStyle}>
            Appropriate technical and organisational
            safeguards are required to protect personal
            information against unauthorised access,
            disclosure, alteration or loss.
          </p>

          <p style={paragraphStyle}>
            Your private booking code should be kept
            confidential. Anyone who obtains this code
            may be able to access information about
            your appointment status.
          </p>

          <p style={paragraphStyle}>
            Please do not share your booking code
            publicly or send sensitive medical
            information through unsecured channels.
          </p>

          <h2 style={headingStyle}>
            9. Information retention
          </h2>

          <p style={paragraphStyle}>
            {retentionPolicy ||
              "The applicable information retention policy is awaiting confirmation."}
          </p>

          <h2 style={headingStyle}>
            10. International data transfers
          </h2>

          <p style={paragraphStyle}>
            {transferPolicy ||
              "Hosting locations, international data transfers and applicable safeguards are awaiting confirmation."}
          </p>

          <h2 style={headingStyle}>
            11. Children and dependants
          </h2>

          <p style={paragraphStyle}>
            Where appointments are requested for
            children or dependants, the person
            submitting the information must have
            appropriate legal authority where required.
          </p>

          <p style={paragraphStyle}>
            Participating healthcare professionals
            must assess the applicable consent and
            confidentiality requirements before
            providing healthcare services.
          </p>

          <h2 style={headingStyle}>
            12. Your rights under POPIA
          </h2>

          <p style={paragraphStyle}>
            Subject to applicable legal requirements,
            you have the right to:
          </p>

          <ul style={listStyle}>
            <li>Request access to your personal information.</li>
            <li>Request correction of inaccurate information.</li>
            <li>Request deletion where legally permitted.</li>
            <li>Object to certain processing activities.</li>
            <li>
              Withdraw consent where processing
              relies on consent.
            </li>
            <li>
              Lodge a complaint with the Information
              Regulator.
            </li>
          </ul>

          <h2 style={headingStyle}>
            13. Appointment confirmations
          </h2>

          <p style={paragraphStyle}>
            Submitting an appointment request does
            not automatically confirm an appointment.
            Your selected pharmacy must review and
            accept the request.
          </p>

          <p style={paragraphStyle}>
            You can use your private booking code
            to check the status of your appointment.
          </p>

          <h2 style={headingStyle}>
            14. Emergency medical services
          </h2>

          <div
            style={{
              background: "#fff4f4",
              border: "1px solid #efcccc",
              padding: "18px",
              borderRadius: "10px",
              color: "#8b2929",
              lineHeight: 1.7,
            }}
          >
            PharmacyAppointments is not an emergency
            medical service. If you require urgent
            medical attention, contact your nearest
            healthcare facility or emergency medical
            services. Do not wait for an online
            appointment confirmation.
          </div>

          <h2 style={headingStyle}>
            15. Contact our privacy representative
          </h2>

          <p style={paragraphStyle}>
            For privacy enquiries, information access,
            corrections or complaints, please contact:
          </p>

          {privacyEmail ? (
            <a
              href={`mailto:${privacyEmail}`}
              style={{
                color: "#087f75",
                fontWeight: 700,
                overflowWrap: "anywhere",
              }}
            >
              {privacyEmail}
            </a>
          ) : (
            <p>Privacy contact details awaiting confirmation.</p>
          )}

          <h2 style={headingStyle}>
            16. Information Regulator South Africa
          </h2>

          <p style={paragraphStyle}>
            You may also lodge a complaint directly
            with the Information Regulator.
          </p>

          <div
            style={{
              padding: "20px",
              border: "1px solid #dce8e6",
              borderRadius: "10px",
              lineHeight: 1.8,
              overflowWrap: "anywhere",
            }}
          >
            <strong>
              Information Regulator South Africa
            </strong>

            <p>
              Website:{" "}
              <a
                href="https://inforegulator.org.za/"
                target="_blank"
                rel="noopener noreferrer"
                style={{ color: "#087f75" }}
              >
                inforegulator.org.za
              </a>
            </p>

            <p>
              Email:{" "}
              <a
                href="mailto:POPIAComplaints@inforegulator.org.za"
                style={{ color: "#087f75" }}
              >
                POPIAComplaints@inforegulator.org.za
              </a>
            </p>

            <a
              href="https://inforegulator.org.za/complaints/"
              target="_blank"
              rel="noopener noreferrer"
              style={{ color: "#087f75" }}
            >
              Submit a privacy complaint
            </a>
          </div>

          <h2 style={headingStyle}>
            17. Changes to this notice
          </h2>

          <p style={paragraphStyle}>
            This privacy notice may be updated to
            reflect changes in the platform,
            healthcare services or applicable laws.
            Material changes should be communicated
            where required.
          </p>

          <div
            style={{
              marginTop: "32px",
              padding: "24px",
              background: "#edf8f5",
              borderRadius: "12px",
              textAlign: "center",
            }}
          >
            <strong style={{ color: "#075e59" }}>
              PharmacyAppointments
            </strong>

            <p style={{ lineHeight: 1.7 }}>
              Connecting patients with participating
              community pharmacy healthcare services
              across South Africa.
            </p>

            <Link
              href="/"
              style={{
                display: "inline-block",
                padding: "14px 26px",
                background: "#075e59",
                color: "#ffffff",
                borderRadius: "9px",
                textDecoration: "none",
                fontWeight: 700,
              }}
            >
              Return to Pharmacy Search
            </Link>
          </div>
        </article>

        <footer
          style={{
            textAlign: "center",
            padding: "30px 10px",
            color: "#647878",
            fontSize: "13px",
            lineHeight: 1.8,
          }}
        >
          © {new Date().getFullYear()} PharmacyAppointments
          <br />
          South Africa · Patient Privacy Notice v1.0
        </footer>
      </div>
    </main>
  );
}
