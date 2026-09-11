"""
Data Consistency Tests for Employee Voucher App
Tests the bug fix for admin/employee data mismatch issue.
Verifies:
1. Admin endpoints return correct field names (advance_amount, platform_fee, disbursed_amount)
2. Employee endpoints return {success, vouchers/history: [...]} format
3. Data consistency between admin and employee views
"""
import pytest
import requests
import os

BASE_URL = os.environ.get('EXPO_PUBLIC_BACKEND_URL', 'https://hr-dashboard-156.preview.emergentagent.com')
TEST_EMPLOYEE_ID = os.environ.get("TEST_EMPLOYEE_ID", "test_employee_id")


class TestAdminEarlySalaryEndpoint:
    """Test GET /api/admin/early-salary - Admin view of all salary requests"""

    def test_admin_early_salary_returns_success(self):
        """Admin early salary endpoint returns 200 and success flag"""
        response = requests.get(f"{BASE_URL}/api/admin/early-salary")
        assert response.status_code == 200, f"Expected 200, got {response.status_code}"
        data = response.json()
        assert data.get("success") == True, "Response should have success: true"
        assert "requests" in data, "Response should contain 'requests' array"
        print(f"✅ Admin early-salary endpoint returns {len(data['requests'])} requests")

    def test_admin_early_salary_has_correct_field_names(self):
        """Verify admin early-salary returns correct field names: advance_amount, platform_fee, disbursed_amount"""
        response = requests.get(f"{BASE_URL}/api/admin/early-salary")
        assert response.status_code == 200
        data = response.json()
        requests_list = data.get("requests", [])
        
        if len(requests_list) > 0:
            first_request = requests_list[0]
            # These are the CORRECT backend field names
            assert "advance_amount" in first_request, f"Field 'advance_amount' missing. Got: {list(first_request.keys())}"
            assert "platform_fee" in first_request, f"Field 'platform_fee' missing. Got: {list(first_request.keys())}"
            assert "disbursed_amount" in first_request, f"Field 'disbursed_amount' missing. Got: {list(first_request.keys())}"
            assert "employee_id" in first_request, "Field 'employee_id' missing"
            assert "status" in first_request, "Field 'status' missing"
            print(f"✅ Admin early-salary has correct fields: advance_amount={first_request['advance_amount']}, platform_fee={first_request['platform_fee']}, disbursed_amount={first_request['disbursed_amount']}")
        else:
            pytest.skip("No salary requests to verify field names")


class TestAdminVouchersEndpoint:
    """Test GET /api/admin/vouchers - Admin view of all vouchers"""

    def test_admin_vouchers_returns_success(self):
        """Admin vouchers endpoint returns 200 and success flag"""
        response = requests.get(f"{BASE_URL}/api/admin/vouchers")
        assert response.status_code == 200, f"Expected 200, got {response.status_code}"
        data = response.json()
        assert data.get("success") == True, "Response should have success: true"
        assert "vouchers" in data, "Response should contain 'vouchers' array"
        print(f"✅ Admin vouchers endpoint returns {len(data['vouchers'])} vouchers")

    def test_admin_vouchers_has_correct_field_names(self):
        """Verify admin vouchers returns correct field names: name, balance, total"""
        response = requests.get(f"{BASE_URL}/api/admin/vouchers")
        assert response.status_code == 200
        data = response.json()
        vouchers = data.get("vouchers", [])
        
        if len(vouchers) > 0:
            first_voucher = vouchers[0]
            # Verify voucher fields
            assert "name" in first_voucher, f"Field 'name' missing. Got: {list(first_voucher.keys())}"
            assert "balance" in first_voucher, f"Field 'balance' missing"
            assert "total" in first_voucher, f"Field 'total' missing"
            assert "employee_id" in first_voucher, "Field 'employee_id' missing"
            print(f"✅ Admin vouchers has correct fields: name={first_voucher['name']}, balance={first_voucher['balance']}, total={first_voucher['total']}")
        else:
            pytest.skip("No vouchers to verify field names")


class TestEmployeeVouchersEndpoint:
    """Test GET /api/vouchers/{employee_id} - Employee view of their vouchers"""

    def test_employee_vouchers_returns_wrapped_format(self):
        """Employee vouchers endpoint returns {success: true, vouchers: [...]} format"""
        response = requests.get(f"{BASE_URL}/api/vouchers/{TEST_EMPLOYEE_ID}")
        assert response.status_code == 200, f"Expected 200, got {response.status_code}"
        data = response.json()
        
        # CRITICAL: Must return wrapped format, not raw array
        assert isinstance(data, dict), f"Response should be object, got {type(data)}"
        assert data.get("success") == True, f"Response should have success: true, got {data}"
        assert "vouchers" in data, f"Response should have 'vouchers' key, got keys: {list(data.keys())}"
        assert isinstance(data["vouchers"], list), f"'vouchers' should be array, got {type(data['vouchers'])}"
        print(f"✅ Employee vouchers returns correct format: {{success: true, vouchers: [{len(data['vouchers'])} items]}}")

    def test_employee_vouchers_data_structure(self):
        """Verify employee vouchers have correct data structure"""
        response = requests.get(f"{BASE_URL}/api/vouchers/{TEST_EMPLOYEE_ID}")
        assert response.status_code == 200
        data = response.json()
        vouchers = data.get("vouchers", [])
        
        if len(vouchers) > 0:
            v = vouchers[0]
            required_fields = ["id", "name", "balance", "total", "expiry", "category"]
            for field in required_fields:
                assert field in v, f"Voucher missing field '{field}'"
            print(f"✅ Employee voucher has all required fields: {required_fields}")


class TestEmployeeHistoryEndpoint:
    """Test GET /api/early-salary/history/{employee_id} - Employee view of their salary history"""

    def test_employee_history_returns_wrapped_format(self):
        """Employee history endpoint returns {success: true, history: [...]} format"""
        response = requests.get(f"{BASE_URL}/api/early-salary/history/{TEST_EMPLOYEE_ID}")
        assert response.status_code == 200, f"Expected 200, got {response.status_code}"
        data = response.json()
        
        # CRITICAL: Must return wrapped format, not raw array
        assert isinstance(data, dict), f"Response should be object, got {type(data)}"
        assert data.get("success") == True, f"Response should have success: true, got {data}"
        assert "history" in data, f"Response should have 'history' key, got keys: {list(data.keys())}"
        assert isinstance(data["history"], list), f"'history' should be array, got {type(data['history'])}"
        print(f"✅ Employee history returns correct format: {{success: true, history: [{len(data['history'])} items]}}")

    def test_employee_history_has_correct_field_names(self):
        """Verify employee history has correct field names"""
        response = requests.get(f"{BASE_URL}/api/early-salary/history/{TEST_EMPLOYEE_ID}")
        assert response.status_code == 200
        data = response.json()
        history = data.get("history", [])
        
        if len(history) > 0:
            h = history[0]
            # These are the CORRECT backend field names
            assert "advance_amount" in h, f"Field 'advance_amount' missing. Got: {list(h.keys())}"
            assert "platform_fee" in h, f"Field 'platform_fee' missing"
            assert "disbursed_amount" in h, f"Field 'disbursed_amount' missing"
            print(f"✅ Employee history has correct fields: advance_amount={h['advance_amount']}, platform_fee={h['platform_fee']}, disbursed_amount={h['disbursed_amount']}")
        else:
            pytest.skip("No history to verify field names")


class TestDataConsistency:
    """Test that admin and employee views show the same data for the configured employee"""

    def test_voucher_data_consistency(self):
        """Admin vouchers and employee vouchers should show same data for configured employee"""
        # Get admin vouchers
        admin_response = requests.get(f"{BASE_URL}/api/admin/vouchers")
        assert admin_response.status_code == 200
        admin_data = admin_response.json()
        admin_vouchers = admin_data.get("vouchers", [])
        
        # Get employee vouchers
        emp_response = requests.get(f"{BASE_URL}/api/vouchers/{TEST_EMPLOYEE_ID}")
        assert emp_response.status_code == 200
        emp_data = emp_response.json()
        emp_vouchers = emp_data.get("vouchers", [])
        
        # Filter admin vouchers for the configured employee
        admin_emp001_vouchers = [v for v in admin_vouchers if v.get("employee_id") == TEST_EMPLOYEE_ID]
        
        # Compare counts
        assert len(emp_vouchers) == len(admin_emp001_vouchers), \
            f"Voucher count mismatch: employee view has {len(emp_vouchers)}, admin view has {len(admin_emp001_vouchers)}"
        
        # Compare specific values
        if len(emp_vouchers) > 0:
            emp_total = sum(v.get("balance", 0) for v in emp_vouchers)
            admin_total = sum(v.get("balance", 0) for v in admin_emp001_vouchers)
            assert emp_total == admin_total, f"Balance mismatch: employee={emp_total}, admin={admin_total}"
            print(f"✅ Voucher data consistent: {len(emp_vouchers)} vouchers, total balance ₹{emp_total}")
        else:
            print("⚠️ No vouchers to compare")

    def test_salary_history_consistency(self):
        """Admin early-salary and employee history should show same data for configured employee"""
        # Get admin salary requests
        admin_response = requests.get(f"{BASE_URL}/api/admin/early-salary")
        assert admin_response.status_code == 200
        admin_data = admin_response.json()
        admin_requests = admin_data.get("requests", [])
        
        # Get employee history
        emp_response = requests.get(f"{BASE_URL}/api/early-salary/history/{TEST_EMPLOYEE_ID}")
        assert emp_response.status_code == 200
        emp_data = emp_response.json()
        emp_history = emp_data.get("history", [])
        
        # Filter admin requests for the configured employee
        admin_emp001_requests = [r for r in admin_requests if r.get("employee_id") == TEST_EMPLOYEE_ID]
        
        # Compare counts
        assert len(emp_history) == len(admin_emp001_requests), \
            f"History count mismatch: employee view has {len(emp_history)}, admin view has {len(admin_emp001_requests)}"
        
        # Compare specific values
        if len(emp_history) > 0:
            emp_total = sum(r.get("disbursed_amount", 0) for r in emp_history)
            admin_total = sum(r.get("disbursed_amount", 0) for r in admin_emp001_requests)
            assert emp_total == admin_total, f"Disbursed amount mismatch: employee={emp_total}, admin={admin_total}"
            print(f"✅ Salary history consistent: {len(emp_history)} requests, total disbursed ₹{emp_total}")
        else:
            print("⚠️ No history to compare")


class TestAdminUsers:
    """Test /api/admin/users endpoint"""

    def test_admin_users_returns_list(self):
        """Admin users endpoint returns user list without crashing"""
        response = requests.get(f"{BASE_URL}/api/admin/users")
        assert response.status_code == 200
        data = response.json()
        assert data.get("success") == True
        assert "users" in data
        assert isinstance(data["users"], list)
        print(f"✅ Admin users returns {len(data['users'])} users")


class TestCalculatedValues:
    """Test that calculated values like total disbursed are correct"""

    def test_total_disbursed_calculation(self):
        """Verify total disbursed amount calculation matches individual records"""
        response = requests.get(f"{BASE_URL}/api/admin/early-salary")
        assert response.status_code == 200
        data = response.json()
        requests_list = data.get("requests", [])
        
        if len(requests_list) > 0:
            # Sum of all disbursed amounts
            total_disbursed = sum(r.get("disbursed_amount", 0) for r in requests_list)
            total_advance = sum(r.get("advance_amount", 0) for r in requests_list)
            total_fees = sum(r.get("platform_fee", 0) for r in requests_list)
            
            # Verify: disbursed = advance - fee
            calculated_disbursed = total_advance - total_fees
            assert abs(total_disbursed - calculated_disbursed) < 1, \
                f"Disbursed calculation mismatch: recorded={total_disbursed}, calculated={calculated_disbursed}"
            
            print(f"✅ Total amounts: advance=₹{total_advance}, fees=₹{total_fees}, disbursed=₹{total_disbursed}")


if __name__ == "__main__":
    pytest.main([__file__, "-v"])
