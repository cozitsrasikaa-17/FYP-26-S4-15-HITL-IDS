export default function Login() {
    return (
      <div style={{ padding: '40px', textAlign: 'center', marginTop: '100px' }}>
        <h1>HITL Dashboard Login</h1>
        <p>This is the Login Page written by Benjamin.</p>
        <button onClick={() => window.location.href = '/'}>Click to Login (Mock)</button>
      </div>
    );
  }
